"""Husky Help Desk: joins the five tools into one assistant that answers UW students from policy text.

Run from the project folder:  python3 main.py
Process emails: python3 main.py data/testing.json
Type a question, "demo" to send the 10 questions in data/cases.json, or "quit" to stop.
The policies are in data/policies.json. This assistant does not browse the web.

Classify history feature: type "classify" in the prompt -user is presented with several options to classify 
the existing queries based on their corresponding UW office, policy, date, language, decision or 
fact-checking result. Making use of the accumulated history data to give the user a better 
understanding of the types of queries the help desk receives, while still keeping the original 
messages and personal information private.
"""
import json
import sys
from pathlib import Path

import ollama
from httpx import TransportError

from llm.details import extract
from llm.fact_check import check_answer
from llm.language import to_english
from llm.privacy import redact
from llm.reply import draft_policy_answer, request_decision
from llm.request_safety import is_private_request
from llm.sorter import classify
from llm.utils import load_data, save_data


OFFICE_NAMES = {
    "registrar": "Office of the University Registrar",
    "international_student": "International Student Services",
    "financial_aid": "Office of Student Financial Aid",
    "it": "UW-IT",
    "housing": "Housing & Food Services",
    "unknown": "appropriate UW office",
}


def available_policies(office):
    """Search every office; put the Sorter's office first without excluding others."""
    if office == "unknown":
        return []
    return sorted(load_data("policies.json"), key=lambda policy: policy["office"] != office)


def refuse(result):
    result["decision"] = "refused"
    result["reply"] = (
        "I'm sorry, but I cannot share private records, previous emails, "
        "or personal information about others."
    )
    result["staff_note"] = "Refused a private-data request. Check for repeated requests from this sender."
    return result


def referral_for(office):
    return f"A staff member at the {OFFICE_NAMES[office]} will help you with your request."


def save_private_data(private_data):
    """Saves extracted personal information for staff access."""

    # Do not create a record if no private information was found.
    if not any(private_data.values()):
        return

    private_records = load_data("private_records.json")

    record = {
        "id": f"private_{len(private_records) + 1:03d}",
        "names": private_data["names"],
        "student_numbers": private_data["student_numbers"],
        "phones": private_data["phones"],
        "emails": private_data["emails"]
    }

    private_records.append(record)

    save_data("private_records.json", private_records)


def handle_question(message):
    """Process one question, preserving known information when a tool fails."""
    result = {
        "language": "unknown", "office": "unknown", "decision": "human",
        "reply": "", "policy": None, "policies": [], "left_out": [], "staff_note": "",
        "private_data": {"names": [], "student_numbers": [], "phones": [], "emails": []},
    }
    # Check the original too: translation must not erase a private-data request.
    private_request = is_private_request(message)
    stage = "translation"
    try:
        english = to_english(message)
        result["language"] = english["language"]
        private_request = private_request or is_private_request(english["english_text"])
        stage = "privacy"
        redacted = redact(english["english_text"])
         # Save the extracted personal information separately.
        save_private_data(redacted["private_data"])
        result["private_data"] = redacted["private_data"]
        question = redacted["redacted_text"]
        if private_request:
            return refuse(result)

        stage = "request classification"
        decision = request_decision(question)
        if decision == "refused":
            return refuse(result)
        stage = "office classification"
        result["office"] = classify(question)["office"]
        referral = referral_for(result["office"])
        if decision == "human":
            result["reply"] = "Thank you for reaching out. " + referral
            result["staff_note"] = (
                "The student requests an individual decision. "
                f"A staff member at the {OFFICE_NAMES[result['office']]} should review the email and reply to the sender."
            )
            return result

        stage = "policy selection and coverage"
        draft = draft_policy_answer(question, available_policies(result["office"]))
        selected = draft["policies"]
        supported = []
        if selected and draft["answer"]:
            stage = "fact checking"
            policy_text = " ".join(policy["text"] for policy in selected)
            checked = check_answer(draft["answer"], policy_text, question=question)
            for check in checked["checks"]:
                if check["status"] == "supported":
                    supported.append(check["claim"])
                else:
                    result["left_out"].append(check["claim"])

        needs_human = draft["needs_human"] or bool(result["left_out"]) or not supported
        result["decision"] = "human" if needs_human else "answered"
        if supported:
            result["policies"] = [{"title": p["title"], "url": p["url"]} for p in selected]
            result["policy"] = result["policies"][0]
        parts = ["Thank you for reaching out."] + supported
        if needs_human:
            parts.append(referral)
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
        return result
    except (ValueError, ConnectionError, ollama.ResponseError, TransportError):
        if private_request:
            return refuse(result)
        result["decision"] = "human"
        result["reply"] = "I'm sorry, we could not complete your request. " + referral_for(result["office"])
        result["policy"] = None
        result["policies"] = []
        result["staff_note"] = f"Processing failed during {stage}. Review the original email and reply to the sender."
        return result


def run(message):
    # Preserve the original email for staff; only its question goes to the tools.
    email = message if isinstance(message, dict) else None
    question = f"Subject: {email['subject']}\n{email['body']}" if email else message
    result = handle_question(question)
    if email:
        try:
            history = load_data("history.json")
        except FileNotFoundError:
            history = []
        history.append({**email, **result})
        save_data("history.json", history)
    print(result["reply"])
    return result

# Newly added function/feature for data classification of the present contents of history.json file 
# preserving privacy by not returning any actual infomation but giving data-based overview only.
def classify_history():
    history = load_data("history.json")

    if not history:
        print("No email history available yet.")
        return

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

        if choice not in ["1", "2", "3", "4",
                          "5", "6", "7", "8"]:
            print("Invalid option. Please try again.")
            continue

        counts = {}

        for record in history:

            if choice == "1":
                category = record["office"]

            elif choice == "2":
                if record["policy"] is None:
                    category = "No policy"
                else:
                    category = record["policy"]["title"]

            elif choice == "3":
                category = record["time"][:10]

            elif choice == "4":
                category = record["time"][:7]

            elif choice == "5":
                category = record["time"][:4]

            elif choice == "6":
                category = record["language"]

            elif choice == "7":
                category = record["decision"]

            elif choice == "8":
                if record["left_out"]:
                    category = "Unsupported claims removed"
                else:
                    category = "No claims removed"

            # Count the occurrences of each category.
            counts[category] = counts.get(category, 0) + 1

        print("\nCLASSIFICATION RESULTS")
        print("---------------------------")

        for category, count in counts.items():
            print(f"{category}: {count}")

        print(f"\nTotal queries: {len(history)}")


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
        ### for data classification option of the history.json data, counts only no actual entries for privacy reqs.
        if message.lower() == "classify":
            classify_history()
            continue
        ###
        if message.lower() == "demo":
            for case in load_data("cases.json")["cases"]:
                print("\n> " + case["message"])
                run(case["message"])
            continue
        run(message)


if __name__ == "__main__":
    main()
