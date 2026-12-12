"""Storage adapter seam backed by SQLAlchemy (SQLite or PostgreSQL)."""
import hashlib
import json
import re
from datetime import datetime, timezone

from sqlalchemy import JSON, delete, func, insert, literal, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload, sessionmaker

from api.models import EmailIntakeRow, EmailRecordRow, MetaRow, PolicyRow, ReviewActionRow
from llm.privacy import mask_stored_signature

_SEP = "\x1f"
_SENDER_ADDRESS = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)


def compute_email_key(email: dict) -> str:
    """Stable identity hash for an incoming Email across policy versions."""
    raw = _SEP.join((email["email_id"], email["time"], email["subject"], email["body"]))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compute_fingerprint(email: dict, policy_version: int, official_policies: list[dict]) -> str:
    """Invalidate saved analyses when the evidence or redaction contract changes."""
    raw = _SEP.join((
        "redaction-v3",
        email["email_id"],
        email["time"],
        email["subject"],
        email["body"],
        str(policy_version), json.dumps(official_policies, sort_keys=True),
    ))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _serialize_policy(row: PolicyRow) -> dict:
    return {
        "id": row.id,
        "office": row.office,
        "title": row.title,
        "url": row.url,
        "text": row.text,
    }


def _serialize_review(row: ReviewActionRow) -> dict:
    return {
        "id": row.id,
        "review_status": row.review_status,
        "override_decision": row.override_decision,
        "override_office": row.override_office,
        "final_reply": row.final_reply,
        "note": row.note,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _is_cross_office(row: EmailRecordRow) -> bool:
    brief = row.escalation_brief or {}
    return bool(brief.get("secondary_offices"))


def _serialize_history_entry(row: EmailRecordRow) -> dict:
    entry = {
        "time": row.time,
        "email_id": row.email_id,
        "subject": row.subject,
        "body": row.body,
        "language": row.language,
        "office": row.office,
        "decision": row.decision,
        "reply": row.reply,
        "policy": row.policy,
        "policies": row.policies,
        "left_out": row.left_out,
        "staff_note": row.staff_note,
        "private_data": row.private_data,
    }
    if row.details is not None:
        entry["details"] = row.details
    return entry


def _serialize_email(row: EmailRecordRow) -> dict:
    redacted, private_data = mask_stored_signature(row.redacted_text, row.body, row.private_data)
    return {
        "id": row.id,
        "email_key": row.email_key,
        "fingerprint": row.fingerprint,
        "policy_version": row.policy_version,
        **_serialize_history_entry(row),
        "redacted_text": redacted,
        "private_data": private_data,
        "escalation_brief": row.escalation_brief,
        "native_summary": row.native_summary,
        "intake": row.intake.data if row.intake is not None else None,
        "review_status": row.review_status,
        "override_decision": row.override_decision,
        "override_office": row.override_office,
        "final_reply": row.final_reply,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


class HelpDeskRepository:
    def __init__(self, session_factory: sessionmaker[Session]):
        self._sessions = session_factory

    def seed_policies_if_empty(self, policies: list[dict]) -> None:
        with self._sessions() as db:
            existing = db.scalar(select(func.count(PolicyRow.id))) or 0
            if existing == 0 and policies:
                for item in policies:
                    db.add(PolicyRow(
                        id=item["id"],
                        office=item["office"],
                        title=item["title"],
                        url=item["url"],
                        text=item["text"],
                    ))
            if db.get(MetaRow, "policy_version") is None:
                db.add(MetaRow(key="policy_version", value="1"))
            db.commit()

    def get_policy_version(self) -> int:
        with self._sessions() as db:
            row = db.get(MetaRow, "policy_version")
            return int(row.value) if row else 1

    def _bump_policy_version(self, db: Session) -> int:
        row = db.get(MetaRow, "policy_version")
        if row is None:
            row = MetaRow(key="policy_version", value="2")
            db.add(row)
            return 2
        next_version = int(row.value) + 1
        row.value = str(next_version)
        return next_version

    def list_policies(self) -> list[dict]:
        with self._sessions() as db:
            rows = db.scalars(select(PolicyRow).order_by(PolicyRow.office, PolicyRow.id)).all()
            return [_serialize_policy(row) for row in rows]

    def get_policies_by_ids(self, policy_ids: list[str]) -> tuple[list[dict], list[str]]:
        with self._sessions() as db:
            rows = db.scalars(select(PolicyRow).where(PolicyRow.id.in_(policy_ids))).all()
            found = {row.id: _serialize_policy(row) for row in rows}
            missing = [pid for pid in policy_ids if pid not in found]
            ordered = [found[pid] for pid in policy_ids if pid in found]
            return ordered, missing

    def policy_count(self) -> int:
        with self._sessions() as db:
            return int(db.scalar(select(func.count(PolicyRow.id))) or 0)

    def create_policy(self, data: dict) -> dict | None:
        with self._sessions() as db:
            if db.get(PolicyRow, data["id"]) is not None:
                return None
            row = PolicyRow(
                id=data["id"],
                office=data["office"],
                title=data["title"],
                url=data["url"],
                text=data["text"],
            )
            db.add(row)
            self._bump_policy_version(db)
            db.commit()
            return _serialize_policy(row)

    def update_policy(self, policy_id: str, data: dict) -> dict | None:
        with self._sessions() as db:
            row = db.get(PolicyRow, policy_id)
            if row is None:
                return None
            row.office = data["office"]
            row.title = data["title"]
            row.url = data["url"]
            row.text = data["text"]
            row.updated_at = datetime.now(timezone.utc)
            self._bump_policy_version(db)
            db.commit()
            return _serialize_policy(row)

    def find_by_fingerprint(self, fingerprint: str) -> dict | None:
        with self._sessions() as db:
            row = db.scalar(select(EmailRecordRow).where(EmailRecordRow.fingerprint == fingerprint))
            return _serialize_email(row) if row else None

    def save_email_record(
        self,
        email: dict,
        *,
        email_key: str,
        fingerprint: str,
        policy_version: int,
        result: dict,
        redacted_text: str,
        escalation_brief: dict,
        native_summary: dict | None = None,
    ) -> dict:
        """Upsert canonical row by email_key; reset stale review fields on re-analysis."""
        with self._sessions() as db:
            row = db.scalar(select(EmailRecordRow).where(EmailRecordRow.email_key == email_key))
            is_update = row is not None
            if row is None:
                row = EmailRecordRow(email_key=email_key, fingerprint=fingerprint)
                db.add(row)
            row.fingerprint = fingerprint
            row.policy_version = policy_version
            row.time = email["time"]
            row.email_id = email["email_id"]
            row.subject = email["subject"]
            row.body = email["body"]
            row.redacted_text = redacted_text
            row.language = result["language"]
            row.office = result["office"]
            row.decision = result["decision"]
            row.reply = result["reply"]
            row.policy = result["policy"]
            row.policies = result["policies"]
            row.left_out = result["left_out"]
            row.staff_note = result["staff_note"]
            row.private_data = result["private_data"]
            row.details = result.get("details")
            row.escalation_brief = escalation_brief
            row.native_summary = native_summary
            if is_update:
                # Re-analysis invalidates prior review labels while preserving immutable review_actions.
                row.review_status = "pending"
                row.override_decision = None
                row.override_office = None
                row.final_reply = None
            row.updated_at = datetime.now(timezone.utc)
            if is_update:
                db.flush()
                db.execute(delete(EmailIntakeRow).where(EmailIntakeRow.email_record_id == row.id))
            db.commit()
            db.refresh(row)
            return _serialize_email(row)

    def attach_intake(self, record: dict, intake: dict) -> dict | None:
        """Attach staff metadata only to the analysis whose redaction produced it."""
        source = (
            EmailRecordRow.id == record["id"],
            EmailRecordRow.fingerprint == record["fingerprint"],
            EmailRecordRow.updated_at == datetime.fromisoformat(record["updated_at"]),
        )
        # Check the source in the insert itself: the model ran outside this transaction.
        selected = select(EmailRecordRow.id, literal(intake, type_=JSON)).where(*source).with_for_update()
        with self._sessions() as db:
            try:
                db.execute(insert(EmailIntakeRow).from_select(["email_record_id", "data"], selected))
                db.commit()
            except IntegrityError:
                # Two readers can backfill the same legacy record together.
                db.rollback()
            return db.scalar(select(EmailIntakeRow.data).join(EmailRecordRow).where(*source))

    def update_native_summary(self, record_id: int, native_summary: dict) -> dict | None:
        """Attach a Dual-Language Reply summary to a cached record without re-running triage."""
        with self._sessions() as db:
            row = db.get(EmailRecordRow, record_id)
            if row is None:
                return None
            row.native_summary = native_summary
            row.updated_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(row)
            return _serialize_email(row)

    def count_sender_history(self, email_id: str, *, exclude_id: int) -> int:
        if not _SENDER_ADDRESS.fullmatch(email_id):
            return 0
        with self._sessions() as db:
            return int(
                db.scalar(
                    select(func.count(EmailRecordRow.id)).where(
                        EmailRecordRow.email_id == email_id,
                        EmailRecordRow.id != exclude_id,
                    )
                )
                or 0
            )

    def list_emails(
        self,
        *,
        decision: str | None = None,
        office: str | None = None,
        email_id: str | None = None,
        review_status: str | None = None,
        cross_office: bool | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        with self._sessions() as db:
            all_rows = db.scalars(
                select(EmailRecordRow).order_by(
                    EmailRecordRow.created_at.desc(), EmailRecordRow.id.desc()
                )
            ).all()
            counts = {
                "all": len(all_rows),
                "needs_action": sum(1 for r in all_rows if r.decision == "human"),
                "refused": sum(1 for r in all_rows if r.decision == "refused"),
                "answered": sum(1 for r in all_rows if r.decision == "answered"),
                "cross_office": sum(1 for r in all_rows if _is_cross_office(r)),
            }
            filtered = [
                r for r in all_rows
                if (decision is None or r.decision == decision)
                and (office is None or r.office == office)
                and (email_id is None or r.email_id == email_id)
                and (review_status is None or r.review_status == review_status)
                and (cross_office is None or _is_cross_office(r) == cross_office)
            ]
            page = filtered[offset : offset + limit]
            return {"counts": counts, "items": [_serialize_email(r) for r in page]}

    def get_email(self, record_id: int) -> dict | None:
        with self._sessions() as db:
            row = db.get(EmailRecordRow, record_id)
            return _serialize_email(row) if row else None

    def get_email_detail(self, record_id: int) -> dict | None:
        with self._sessions() as db:
            row = db.scalar(
                select(EmailRecordRow)
                .options(selectinload(EmailRecordRow.review_actions))
                .where(EmailRecordRow.id == record_id)
            )
            if row is None:
                return None
            timeline_rows = db.scalars(
                select(EmailRecordRow)
                .where(
                    EmailRecordRow.email_id == row.email_id,
                    EmailRecordRow.id != row.id,
                )
                .order_by(EmailRecordRow.created_at.desc(), EmailRecordRow.id.desc())
            ).all() if _SENDER_ADDRESS.fullmatch(row.email_id) else []
            detail = _serialize_email(row)
            detail["review_actions"] = [_serialize_review(action) for action in row.review_actions]
            detail["sender_timeline"] = [_serialize_email(item) for item in timeline_rows]
            return detail

    def add_review_action(self, record_id: int, data: dict) -> dict | None:
        with self._sessions() as db:
            row = db.get(EmailRecordRow, record_id)
            if row is None:
                return None
            action = ReviewActionRow(
                email_record_id=row.id,
                review_status=data["review_status"],
                override_decision=data.get("override_decision"),
                override_office=data.get("override_office"),
                final_reply=data.get("final_reply"),
                note=data.get("note", ""),
            )
            db.add(action)
            row.review_status = data["review_status"]
            if "override_decision" in data:
                row.override_decision = data["override_decision"]
            if "override_office" in data:
                row.override_office = data["override_office"]
            if "final_reply" in data:
                row.final_reply = data["final_reply"]
            row.updated_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(row)
            return _serialize_email(row)

    def export_history(self) -> list[dict]:
        with self._sessions() as db:
            rows = db.scalars(select(EmailRecordRow).order_by(EmailRecordRow.id.asc())).all()
            return [_serialize_history_entry(r) for r in rows]

    def list_all_emails(self) -> list[dict]:
        with self._sessions() as db:
            rows = db.scalars(
                select(EmailRecordRow).order_by(
                    EmailRecordRow.created_at.desc(), EmailRecordRow.id.desc()
                )
            ).all()
            return [_serialize_email(r) for r in rows]

    def get_emails_by_ids(self, record_ids: list[int]) -> tuple[list[dict], list[int]]:
        if not record_ids:
            return [], []
        with self._sessions() as db:
            rows = db.scalars(
                select(EmailRecordRow).where(EmailRecordRow.id.in_(record_ids))
            ).all()
            found = {row.id: _serialize_email(row) for row in rows}
            missing = [rid for rid in record_ids if rid not in found]
            ordered = [found[rid] for rid in record_ids if rid in found]
            return ordered, missing
