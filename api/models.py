"""SQLAlchemy ORM models for emails, staff review audits, policies, and metadata."""
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class MetaRow(Base):
    __tablename__ = "meta"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(String(256), nullable=False)


class PolicyRow(Base):
    __tablename__ = "policies"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    office: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    url: Mapped[str] = mapped_column(String(512), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class EmailRecordRow(Base):
    __tablename__ = "email_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    policy_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    time: Mapped[str] = mapped_column(String(64), nullable=False)
    email_id: Mapped[str] = mapped_column(String(256), nullable=False, index=True)
    subject: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    redacted_text: Mapped[str] = mapped_column(Text, nullable=False, default="")

    language: Mapped[str] = mapped_column(String(64), nullable=False, default="unknown")
    office: Mapped[str] = mapped_column(String(64), nullable=False, default="unknown", index=True)
    decision: Mapped[str] = mapped_column(String(32), nullable=False, default="human", index=True)
    reply: Mapped[str] = mapped_column(Text, nullable=False, default="")
    policy: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    policies: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    left_out: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    staff_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    private_data: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    escalation_brief: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    native_summary: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    intake: Mapped["EmailIntakeRow | None"] = relationship(lazy="selectin", cascade="all, delete-orphan")

    review_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="pending", index=True
    )
    override_decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    override_office: Mapped[str | None] = mapped_column(String(64), nullable=True)
    final_reply: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, index=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    review_actions: Mapped[list["ReviewActionRow"]] = relationship(
        back_populates="email_record",
        order_by="ReviewActionRow.id",
        cascade="all, delete-orphan",
    )


class EmailIntakeRow(Base):
    __tablename__ = "email_intakes"

    email_record_id: Mapped[int] = mapped_column(
        ForeignKey("email_records.id", ondelete="CASCADE"), primary_key=True,
    )
    data: Mapped[dict] = mapped_column(JSON, nullable=False)


class ReviewActionRow(Base):
    __tablename__ = "review_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email_record_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("email_records.id", ondelete="CASCADE"), nullable=False, index=True
    )
    review_status: Mapped[str] = mapped_column(String(32), nullable=False)
    override_decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    override_office: Mapped[str | None] = mapped_column(String(64), nullable=True)
    final_reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    email_record: Mapped[EmailRecordRow] = relationship(back_populates="review_actions")
