"""HHD.A Sorter: decides which UW office should answer a student's question, and how urgent it is.

Function: classify(message)

Input:
    message (str): the question in English, with personal details hidden.
    Sample: "How do I get a travel signature on my I-20 before my flight next week?"

Output (dict):
    office (str): registrar, international_student, financial_aid, it, housing or unknown.
    urgency (str): high, normal or low.
    reason (str): one short sentence that explains the choice.
    Sample: {"office": "international_student", "urgency": "high",
             "reason": "Travel signatures are given by International Student Services."}

Raises ValueError if the LLM's answer can't be used.
Test it: python3 llm/sorter.py      Score it: python3 score.py sorter
"""
# This lets the file work both as "python3 llm/sorter.py" and as "from llm.sorter import ...".
if __package__:
    from .provider import generate_json
    from .utils import read_json
else:
    from provider import generate_json
    from utils import read_json

OFFICES = ["registrar", "international_student", "financial_aid", "it", "housing", "unknown"]
URGENCIES = ["high", "normal", "low"]

instruction = """
You are a student support assistant at the
University of Washington.

Read the student's question and classify it
into the most appropriate office.

Determine the urgency and give a short reason.
Focus on what the student actually needs,
not just individual keywords.
Choose only one office.
"""

context = """
Office categories:

registrar:
Course registration, enrollment, adding or dropping
classes, late registration, registration deadlines,
transcripts, and academic records.
Adding a class before or after the quarter starts
is a registration issue.

international_student:
F-1 and J-1 status, I-20, DS-2019, travel signatures,
OPT, CPT, and immigration requirements.
Only choose this office when the student actually
needs help with immigration or visa-related matters.

financial_aid:
FAFSA, WASFA, grants, scholarships, student loans,
financial aid payments, and tuition due dates.

it:
UW NetID, passwords, Duo authentication, login
problems, university email, and technical support.

housing:
UW residence halls, housing applications,
housing deposits, room assignments, roommate
issues, and housing cancellations.

unknown:
Use this only when none of the listed offices
handles the student's main request.

Classification rules:
- Identify the student's main request first.
- Classify based on the help needed, not the
  student's identity or individual keywords.
- Background information should not determine
  the office unless it is directly relevant.
- Being an international student does not mean
  every question belongs to international_student.
- General enrollment and course registration
  questions belong to registrar.
- Enrollment questions about immigration status
  belong to international_student.
- Technical access problems belong to it.
- Housing deposits and payments belong to housing.
- Tuition payment deadlines belong to financial_aid, not registrar. A quarter
  name such as Winter 2027 does not make a tuition question a registration question.
- Do not choose unknown if a listed office can
  handle the request.
- Questions about when or how to add, drop, withdraw from, swap, or change a class
  belong to registrar, even when the student mentions an international background.
  Choose international_student only when the requested help concerns immigration
  status, visa rules, or authorization related to F-1 or J-1 status.

Urgency levels:
high: An immediate problem or approaching deadline.
normal: A regular request without immediate time pressure.
low: General information or long-term planning.
"""

examples = """
Example 1
Question: I changed my legal name and need it updated on my academic record.
Output: {"office": "registrar", "urgency": "normal", "reason": "The registrar handles changes to student academic records."}

Example 2
Question: I am an F-1 student and have questions about whether I can work off campus.
Output: {"office": "international_student", "urgency": "normal", "reason": "International student advisers handle F-1 employment questions."}

Example 3
Question: I need to understand why my student loan was not included in my aid offer.
Output: {"office": "financial_aid", "urgency": "normal", "reason": "The financial aid office handles student loans and aid offers."}

Example 4
Question: My UW email suddenly stopped sending messages, but I can still sign in.
Output: {"office": "it", "urgency": "normal", "reason": "UW-IT handles technical problems with university email."}

Example 5
Question: I need to request a different room in my residence hall.
Output: {"office": "housing", "urgency": "normal", "reason": "Housing handles residence hall room assignments."}

Example 6
Question: Where can I find a good restaurant near campus?
Output: {"office": "unknown", "urgency": "low", "reason": "Restaurant recommendations are not handled by the listed UW offices."}

Example 7
Question: My Duo account works, but I need to add a class before registration closes tonight.
Output: {"office": "registrar", "urgency": "high", "reason": "The main request is an urgent course registration issue handled by the registrar."}

Example 8
Question: When is tuition due for Winter 2027?
Output: {"office": "financial_aid", "urgency": "low", "reason": "The financial aid office handles tuition due dates."}
"""

output_format = """
Return only one valid JSON object in exactly this structure:

{
  "office": "one allowed office label",
  "urgency": "high, normal, or low",
  "reason": "one short sentence"
}

Requirements:

- Include exactly these three keys: office, urgency, and reason.
- Use double quotes for all keys and string values.
- Do not add Markdown, code fences, headings, comments, or text outside the JSON.
- office must be one of:
  registrar, international_student, financial_aid, it, housing, unknown.
- urgency must be one of:
  high, normal, low.
- reason must be a non-empty string containing one short sentence.
"""


def build_prompt(message):
    prompt = f"""<instruction>{instruction}</instruction>
<context>{context}</context>
<examples>{examples}</examples>
<output_format>{output_format}</output_format>
<query>Question: {message}
Output:</query>"""
    return prompt


def classify(message):
    prompt = build_prompt(message)
    attempts = 0

    while attempts < 3:
        raw = generate_json(prompt, stage="sorter", max_tokens=500, temperature=0)

        answer = read_json(raw)

        if (
            "office" in answer
            and "urgency" in answer
            and "reason" in answer
            and answer["office"] in OFFICES
            and answer["urgency"] in URGENCIES
            and isinstance(answer["reason"], str)
            and answer["reason"].strip()
        ):
            return {
                "office": answer["office"],
                "urgency": answer["urgency"],
                "reason": answer["reason"]
            }

        attempts += 1

    raise ValueError("Invalid classification")


if __name__ == "__main__":
    message = input("Question: ")
    print(classify(message))
