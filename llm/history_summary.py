"""Read-only batch history reports for the CLI and staff console."""
import json
from collections import Counter
from datetime import datetime
from typing import Literal

if __package__:
    from .utils import load_data, load_text
else:
    from utils import load_data, load_text


HistoryGroup = Literal["office", "policy", "day", "month", "year", "language", "decision", "fact_check"]


class HistorySummaryUnavailable(Exception):
    """The batch history could not be read as a list of records."""

    def __init__(self):
        super().__init__("Batch history is unavailable.")


# Language detection returns free text. Only known language names can become public labels.
_LANGUAGES = """
Abkhaz|Afar|Afrikaans|Akan|Albanian|Amharic|Arabic|Aragonese|Armenian|Assamese|Avaric|Avestan|Aymara|Azerbaijani
Bambara|Bashkir|Basque|Belarusian|Bengali|Bihari|Bislama|Bosnian|Breton|Bulgarian|Burmese
Cantonese|Catalan|Cebuano|Chamorro|Chechen|Chichewa|Chinese|Church Slavonic|Chuvash|Cornish|Corsican|Cree|Croatian|Czech
Danish|Divehi|Dutch|Dzongkha|English|Esperanto|Estonian|Ewe|Faroese|Fijian|Filipino|Finnish|French|Frisian|Fulah
Galician|Georgian|German|Greek|Greenlandic|Guarani|Gujarati|Haitian Creole|Hausa|Hebrew|Herero|Hindi|Hiri Motu
Hmong|Hungarian|Icelandic|Ido|Igbo|Indonesian|Interlingua|Interlingue|Inuktitut|Inupiaq|Irish|Italian
Japanese|Javanese|Kannada|Kanuri|Kashmiri|Kazakh|Khmer|Kikuyu|Kinyarwanda|Kirundi|Komi|Kongo|Korean|Kurdish|Kwanyama|Kyrgyz
Lao|Latin|Latvian|Limburgish|Lingala|Lithuanian|Luba-Katanga|Luganda|Luxembourgish
Macedonian|Malagasy|Malay|Malayalam|Maltese|Mandarin|Manx|Maori|Marathi|Marshallese|Mongolian
Nauru|Navajo|Ndonga|Nepali|North Ndebele|Northern Sami|Norwegian|Norwegian Bokmål|Norwegian Nynorsk
Occitan|Odia|Ojibwe|Oromo|Ossetian|Pali|Pashto|Persian|Polish|Portuguese|Punjabi|Quechua
Romanian|Romansh|Russian|Samoan|Sango|Sanskrit|Sardinian|Scottish Gaelic|Serbian|Shona|Sichuan Yi|Sindhi
Sinhala|Slovak|Slovenian|Somali|Sotho|South Ndebele|Spanish|Sundanese|Swahili|Swati|Swedish
Tagalog|Tahitian|Tajik|Tamil|Tatar|Telugu|Thai|Tibetan|Tigrinya|Tongan|Tsonga|Tswana|Turkish|Turkmen|Twi
Uighur|Ukrainian|Urdu|Uyghur|Uzbek|Venda|Vietnamese|Volapük|Walloon|Welsh|Western Frisian|Wolof|Xhosa|Yiddish|Yoruba|Zhuang|Zulu
""".strip().replace("\n", "|").split("|")

_LABELS = {
    "office": {"registrar": "Registrar", "international_student": "ISS (International)",
               "financial_aid": "Financial Aid", "it": "UW-IT", "housing": "Housing & Food",
               "unknown": "General UW"},
    "language": {language.casefold(): language for language in _LANGUAGES},
    "decision": {"answered": "Answered", "human": "Needs staff", "refused": "Refused"},
    "fact_check": {"supported": "Supported", "needs_review": "Needs review", "not_checked": "Not checked"},
}


def _date_label(value: object, group_by: HistoryGroup) -> str:
    try:
        day = datetime.fromisoformat(value).date() if isinstance(value, str) else None
    except ValueError:
        day = None
    if day is None:
        return "Unknown"
    return day.isoformat()[:{"day": 10, "month": 7, "year": 4}[group_by]]


def _policy_labels(record: dict, official_titles: set[str]) -> set[str]:
    citations = record.get("policies") or []
    if not citations and record.get("policy") is not None:
        citations = [record["policy"]]
    if not isinstance(citations, list):
        return {"Unknown"}
    labels = set()
    for citation in citations:
        title = citation.get("title") if isinstance(citation, dict) else None
        labels.add(title if isinstance(title, str) and title in official_titles else "Unknown")
    return labels or {"No cited policy"}


def read_batch_history_summary(group_by: HistoryGroup = "office", official_policies: list[dict] | None = None) -> dict:
    """Count saved batch emails on demand, exposing only allowlisted labels and counts."""
    try:
        text = load_text("history.json")
        records = json.loads(text) if text.strip() else []
    except FileNotFoundError:
        records = []
    except (ValueError, OSError) as exc:
        raise HistorySummaryUnavailable from exc
    if not isinstance(records, list) or any(not isinstance(record, dict) for record in records):
        raise HistorySummaryUnavailable

    official_titles = set()
    if group_by == "policy" and records:
        try:
            if official_policies is None:
                official_policies = load_data("policies.json")
            official_titles = {policy["title"] for policy in official_policies}
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise HistorySummaryUnavailable from exc

    counts: Counter[str] = Counter()
    for record in records:
        if group_by == "policy":
            counts.update(_policy_labels(record, official_titles))
        elif group_by in ("day", "month", "year"):
            counts[_date_label(record.get("time"), group_by)] += 1
        else:
            value = record.get("fact_check_status" if group_by == "fact_check" else group_by)
            key = value.strip().casefold() if isinstance(value, str) else ""
            counts[_LABELS[group_by].get(key, "Unknown")] += 1

    buckets = [{"label": label, "count": count}
               for label, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))]
    return {"group_by": group_by, "total": len(records), "buckets": buckets}
