"""Husky Help Desk: joins the five tools into one assistant that answers UW students from policy text.

Run from the project folder:  python3 main.py
Process emails: python3 main.py data/testing.json
Type a question, "demo" to send the 10 questions in data/cases.json, or "quit" to stop.
The policies are in data/policies.json. This assistant does not browse the web.

Type "classify" for counts of saved batch emails by office, policy, date, language,
decision or fact-check result. The report displays only category names and counts.
"""
import json
import re
import sys
from pathlib import Path

import ollama
from httpx import TransportError

from llm.copilot import grounded_chat_answer, partition_checked_claims, verified_policies
from llm.details import extract
from llm.email_formatting import OFFICE_NAMES, format_email_reply, referral_for
from llm.fact_check import check_answer
from llm.history_summary import HistorySummaryUnavailable, read_batch_history_summary
from llm.language import to_english
from llm.privacy import redact
from llm.reply import choose_policies, draft_policy_answer, request_decision
from llm.request_safety import REFUSAL_TEXT, is_private_request
from llm.retriever import retrieve_policies
from llm.sorter import classify
from llm.utils import load_data, save_data


def available_policies(office, question=""):
    """Retrieve candidate policies; put the Sorter's office first without excluding others."""
    if office == "unknown":
        return []
    return retrieve_policies(question, load_data("policies.json"), primary_office=office)


def empty_result():
    return {
        "language": "unknown", "office": "unknown", "decision": "human",
        "reply": "", "policy": None, "policies": [], "left_out": [], "staff_note": "",
        "private_data": {"names": [], "student_numbers": [], "phones": [], "emails": []},
    }


def refuse(result):
    result["decision"] = "refused"
    result["reply"] = REFUSAL_TEXT
    result["staff_note"] = "Refused a private-data request. Check for repeated requests from this sender."
    return result


def fallback_result(result, stage, *, private_request=False):
    if private_request:
        return refuse(result)
    result["decision"] = "human"
    result["reply"] = "I'm sorry, we could not complete your request. " + referral_for(result["office"])
    result["policy"] = None
    result["policies"] = []
    result["staff_note"] = f"Processing failed during {stage}. Review the original email and reply to the sender."
    return result


def analyze_question(message, *, policies=None, interactive=False):
    """Process one question and return (result, context) without mutating disk state."""
    result = empty_result()
    context = {"redacted_text": "", "urgency": "normal", "selected_policies": [],
               "fact_check_status": "not_checked"}
    # Check the original too: translation must not erase a private-data request.
    private_request = is_private_request(message)
    stage = "translation"
    try:
        english = to_english(message)
        result["language"] = english["language"]
        private_request = private_request or is_private_request(english["english_text"])
        stage = "privacy"
        redacted = redact(english["english_text"], original_text=message)
        result["private_data"] = redacted["private_data"]
        question = redacted["redacted_text"]
        context["redacted_text"] = question
        if private_request:
            return refuse(result), context

        stage = "request classification"
        decision = request_decision(question)
        if decision == "refused":
            return refuse(result), context
        stage = "office classification"
        classification = classify(question)
        result["office"] = classification["office"]
        context["urgency"] = classification.get("urgency", "normal")
        referral = referral_for(result["office"])
        # A personal decision can come with a separate request for public instructions.
        if decision == "human" and not re.search(
            r"\b(?:where|how) (?:can|could|should|do|would|may) (?:i|we|students?)\b", question, re.I
        ):
            if policies is not None:
                stage = "policy selection for staff"
                candidates = retrieve_policies(question, policies, primary_office=result["office"])
                context["selected_policies"] = choose_policies(question, candidates)
            result["reply"] = "Thank you for reaching out. " + referral
            result["staff_note"] = (
                "The student requests an individual decision. "
                f"A staff member at the {OFFICE_NAMES[result['office']]} should review the email and reply to the sender."
            )
            return result, context

        stage = "policy selection and coverage"
        candidates = (
            available_policies(result["office"], question)
            if policies is None
            else retrieve_policies(question, policies, primary_office=result["office"])
        )
        draft = draft_policy_answer(question, candidates)
        selected = draft["policies"]
        context["selected_policies"] = list(selected)
        supported = []
        if selected and draft["answer"]:
            stage = "fact checking"
            policy_text = " ".join(policy["text"] for policy in selected)
            context["fact_check_status"] = "unknown"
            checked = check_answer(draft["answer"], policy_text, question=question)
            context["fact_check_status"] = checked.get("status", "unknown")
            supported, result["left_out"] = partition_checked_claims(checked)
            if interactive and supported:
                selected = verified_policies(selected, supported)
                stage = "interactive reply"
                supported = []
                if selected:
                    supported.append(grounded_chat_answer(question, [p["text"] for p in selected]))

        needs_human = decision == "human" or draft["needs_human"] or bool(result["left_out"]) or not supported
        result["decision"] = "human" if needs_human else "answered"
        if supported:
            result["policies"] = [{"title": p["title"], "url": p["url"]} for p in selected]
            result["policy"] = result["policies"][0]
        parts = ["Thank you for reaching out."] + supported
        if needs_human:
            parts.append(referral)
            if decision == "human":
                reason = "The student requests an individual decision."
            else:
                reason = "; ".join(draft.get("unanswered", [])) or "The policy evidence does not fully answer the request."
            result["staff_note"] = (
                reason.rstrip(".") + ". "
                f"A staff member at the {OFFICE_NAMES[result['office']]} should review the email and reply to the sender."
            )
        else:
            titles = "; ".join(p["title"] for p in selected)
            result["staff_note"] = f"Answered from {titles}. Nothing to do."
        result["reply"] = " ".join(parts)

        # Staff-only metadata must not prevent a valid answer from being sent.
        if selected:
            result["details"] = {"deadlines": [], "fees": [], "required_documents": []}
        for policy in selected:
            try:
                details = extract(policy["text"])
                for key in result["details"]:
                    result["details"][key] = list(dict.fromkeys(result["details"][key] + details[key]))
            except (ValueError, ConnectionError, ollama.ResponseError, TransportError):
                result["staff_note"] = result["staff_note"].replace(" Nothing to do.", "")
                result["staff_note"] += f" Details extraction failed for {policy['title']}; check that policy manually."
        return result, context
    except (ValueError, ConnectionError, ollama.ResponseError, TransportError):
        return fallback_result(result, stage, private_request=private_request), context
    finally:
        # All return paths share the same email greeting and signature.
        result["reply"] = format_email_reply(result["reply"])


def handle_question(message):
    """Process one question, preserving known information when a tool fails."""
    result, _ = analyze_question(message)
    return result


def run(message):
    # Preserve the original email for staff; only its question goes to the tools.
    email = message if isinstance(message, dict) else None
    question = f"Subject: {email['subject']}\n{email['body']}" if email else message
    result, context = analyze_question(question)
    if email:
        result["fact_check_status"] = context["fact_check_status"]
        try:
            history = load_data("history.json")
        except FileNotFoundError:
            history = []
        history.append({**email, **result})
        save_data("history.json", history)
    print(result["reply"])
    return result


def classify_history():
    """Show batch history counts without displaying individual emails."""
    groups = {"1": "office", "2": "policy", "3": "day", "4": "month",
              "5": "year", "6": "language", "7": "decision", "8": "fact_check"}

    while True:
        print("\nHISTORY CLASSIFICATION")
        print("1. By UW office")
        print("2. By policy")
        print("3. By day")
        print("4. By month")
        print("5. By year")
        print("6. By language")
        print("7. By decision")
        print("8. By fact-checking result")
        print("0. Return to main menu")

        choice = input("\nSelect an option: ").strip()
        if choice == "0":
            break
        if choice not in groups:
            print("Invalid option. Please try again.")
            continue

        try:
            summary = read_batch_history_summary(groups[choice])
        except HistorySummaryUnavailable:
            print("Batch history is unavailable. Check the file and try again.")
            continue
        print("\nCLASSIFICATION RESULTS")
        print("---------------------------")
        for bucket in summary["buckets"]:
            print(f"{bucket['label']}: {bucket['count']}")
        print(f"Total emails: {summary['total']}")


def main():
    if len(sys.argv) > 1:
        emails = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        required = ("time", "email_id", "subject", "body")
        if not isinstance(emails, list) or not all(
            isinstance(email, dict)
            and all(isinstance(email.get(key), str) for key in required)
            for email in emails
        ):
            raise ValueError("Expected a list of emails with time, email_id, subject, and body strings.")
        for email in emails:
            run(email)
        return

    print("Husky Help Desk. Type a question, classify, demo, or quit.")
    while True:
        message = input("\n> ").strip()
        if message.lower() in ("quit", "exit"):
            break
        if not message:
            continue
        if message.lower() == "classify":
            classify_history()
            continue
        if message.lower() == "demo":
            for case in load_data("cases.json")["cases"]:
                print("\n> " + case["message"])
                run(case["message"])
            continue
        result, _ = analyze_question(message, interactive=True)
        print(result["reply"])


if __name__ == "__main__":
    main()
