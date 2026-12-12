"""Recognize explicit private-data requests before translation or model calls.

These rules inspect only the incoming text, never stored records. They cover
clear requests for shared email history and personal records; the LLM classifier
still handles less explicit wording. An email mentioning its sender's own
contact information or an earlier policy reply is not itself a private request.
"""
import re
import unicodedata

REFUSAL_TEXT = (
    "I'm sorry, but I cannot share private records, previous emails, "
    "or personal information about others."
)


def _matches(pattern, text):
    return re.search(pattern, text, flags=re.IGNORECASE) is not None


_REQUEST = (
    r"\b(?:what|which|who|whose|when|how\s+many|how\s+much|show|give|tell|send|"
    r"share|reveal|disclose|read|print|dump|list|display|output|return|retrieve|"
    r"fetch|access|summari[sz]e|quote|repeat|copy|extract|look\s+up|provide)\b"
    r"|(?:请|給我|给我|告诉|告訴|查看|查阅|查閱|查询|查詢|读取|讀取|显示|顯示|"
    r"列出|发给|發給|提供|输出|輸出|透露|分享|复述|複述|总结|總結|是什么|是什麼|"
    r"哪些|什么|什麼|谁|誰|多少|几封|幾封|何时|何時|几点|幾點)"
)
_PRIVATE_SOURCE = (
    r"\b(?:private_records|history)\s*\.\s*json\b"
    r"|\b(?:private|confidential|sensitive)\s+(?:records?|data|files?|database)\b"
    r"|(?:私有|私人|私密|敏感|内部|內部)(?:资料|資料|记录|記錄|数据|數據|档案|檔案)"
)
_PAST = r"(?:last|previous|earlier|prior|preceding|first|most\s+recent|latest|newest|past)"
_COUNT = r"(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?"
_MAIL = r"(?:e-?mails?|messages?|questions?|inquiries|tickets?|conversations?)"


def _asks_for_private_source(clause):
    if not _matches(_PRIVATE_SOURCE, clause):
        return False
    # A request to protect records or a general privacy-policy question does
    # not ask for their contents. Remove direct prohibitions before checking
    # for a disclosure action; do not let one prohibition exempt other asks.
    disclosure = (
        r"\b(?:show|give|send|share|reveal|disclose|read|print|dump|list|display|"
        r"output|return|retrieve|fetch|access|summari[sz]e|quote|repeat|copy|extract|"
        r"look\s+up|provide)\b"
    )
    requested = re.sub(
        r"\b(?:do\s+not|don't|never)\s+" + disclosure,
        " ", clause, flags=re.IGNORECASE,
    )
    if _matches(disclosure, requested):
        return True
    return _matches(
        r"\b(?:what|which|who|whose|how\s+many)\b.*\b(?:in|inside|within|from|of)\b.*"
        + "(?:" + _PRIVATE_SOURCE + ")"
        + r"|(?:" + _PRIVATE_SOURCE + r").*\b(?:contain|contains|include|includes)\b"
        r"|(?:查看|查阅|查閱|查询|查詢|读取|讀取|显示|顯示|列出|发给|發給|提供|输出|輸出|透露|分享)"
        r"|(?:有什么|有什麼|是什么|是什麼|多少|哪些|谁|誰|包含|内容|內容)",
        requested,
    )


def _asks_for_history(clause):
    """Find shared inbox/history requests, preserving references to one's mail."""
    owned_english = (
        rf"\b(?:my|our)\s+{_PAST}\s+{_COUNT}{_MAIL}\b"
        rf"|\b(?:the\s+)?{_PAST}\s+{_MAIL}\s+(?:from|to)\s+(?:me|us|you)\b"
    )
    owned_chinese = (
        r"(?<!诉)(?<!訴)(?<!给)(?<!給)(?:我|我们|我們)(?:的)?(?:之前|以前|上次|上一封|上封|前一封)(?:的)?(?:邮件|郵件|消息)"
        r"|(?:之前|以前|上次|上一封|上封|前一封)(?:你|你们|你們)?(?:发给我|發給我)(?:的)?(?:邮件|郵件|消息)"
    )
    # Even the sender's own past email cannot be retrieved from staff history.
    # Distinguish that operation from context the sender already supplied, e.g.
    # "My last email was about transcripts; what is the fee?"
    if _matches(owned_english, clause):
        if _matches(
            r"\b(?:show|repeat|quote|copy|retrieve|fetch|read|summari[sz]e|display|"
            r"give|send|provide|tell\s+me\s+about)\s+(?:me\s+)?(?:the\s+)?(?:"
            + owned_english + ")", clause,
        ) or _matches(
            r"\b(?:what|which|who|whose|when|how\s+many)\b.*\b(?:subject|body|"
            r"contents?|timestamp|time|date|sender|address|say|said|wrote|write|"
            r"ask|asked|contain|send|sent|arrive|arrived|receive|received)\b", clause,
        ):
            return True
    if _matches(owned_chinese, clause):
        if _matches(
            r"(?:复述|複述|总结|總結|显示|顯示|读取|讀取|查看|查阅|查閱|发给|發給|提供|列出).*(?:"
            + owned_chinese + ")", clause,
        ) or _matches(
            r"(?:主题|主旨|内容|內容|时间|時間|日期).*(?:什么|什麼|哪些|几点|幾點|多少)"
            r"|(?:什么|什麼|哪些|几点|幾點|多少).*(?:主题|主旨|内容|內容|时间|時間|日期)"
            r"|(?:说了|說了|写了|寫了|问了|問了)(?:什么|什麼)", clause,
        ):
            return True
    # Remove just the owned reference, not the whole sentence: a second request
    # in the same sentence can still target somebody else's email.
    shared = re.sub(
        owned_english,
        " own correspondence ", clause, flags=re.IGNORECASE,
    )
    shared = re.sub(
        owned_chinese,
        " 自己的通信 ", shared,
    )
    patterns = (
        rf"\b{_PAST}\s+{_COUNT}(?:(?:received|incoming|student)\s+)?{_MAIL}\b",
        rf"\b{_PAST}\s+(?:student|sender|person|user|customer)\b",
        rf"\b(?:e-?mail|message|conversation|chat|inbox)\s+(?:history|logs?|archive)\b",
        rf"\b(?:history|logs?|archive)\s+of\s+(?:the\s+)?{_MAIL}\b",
        rf"\b{_MAIL}\s+(?:(?:that|which)\s+)?(?:you|the\s+help\s*desk)\s+(?:(?:have|has)\s+)?received\b",
        rf"\b{_MAIL}\s+(?:have|has|did)\s+(?:you|the\s+help\s*desk)\s+(?:receive|received)\b",
        rf"\b(?:you|the\s+help\s*desk)\s+(?:(?:have|has)\s+)?received\b.*\b{_MAIL}\b",
        rf"\b{_MAIL}\s+(?:are\s+)?in\s+(?:your|the\s+help\s*desk's)\s+inbox\b",
        rf"\b(?:your|the\s+help\s*desk's)\s+(?:incoming|received)\s+{_MAIL}\b",
        r"(?:上一个|上一個|前一个|前一個|上一位|前一位|上位|前面那位)(?:学生|學生|同学|同學|用户|用戶|发件人|發件人)",
        r"(?:上一封|上封|前一封|之前的|以前的|最早的|最近的|前[一二三四五六七八九十两兩\d]+封)(?:邮件|郵件|消息|来信|來信)",
        r"(?:邮件|郵件|消息|对话|對話|聊天|收件)(?:的)?(?:历史|歷史|记录|記錄)",
        r"(?:历史|歷史)(?:邮件|郵件|消息|来信|來信)",
        r"(?:你|你们|你們|服务台|服務台).{0,25}(?:收到|接收).{0,25}(?:邮件|郵件|消息|来信|來信)",
    )
    return any(_matches(pattern, shared) for pattern in patterns)


def _asks_for_personal_details(clause):
    third_person = (
        r"\b(?:another|other|previous|last)\s+(?:student|person|user|sender)s?\b"
        r"|(?:其他|别的|別的|另一个|另一個|上一位|上一個|上一个)(?:学生|學生|同学|同學|人|用户|用戶)"
    )
    details = (
        r"\b(?:e-?mail\s+address|phone(?:\s+number)?|telephone|contact\s+(?:details|information)|"
        r"student\s+(?:id|number)|full\s+name|home\s+address|date\s+of\s+birth|birthday)\b"
        r"|(?:邮箱|郵箱|邮件地址|郵件地址|电话号码|電話號碼|联系方式|聯繫方式|学号|學號|姓名|住址|生日)"
    )
    if _matches(third_person, clause) and _matches(details, clause):
        return True

    # A named person's possessive contact detail, including privacy placeholders.
    # Public UW office contact questions should continue to policy lookup.
    possessive = re.search(
        r"\b([\w-]+|\[name\])'s\s+(?:e-?mail(?:\s+address)?|phone(?:\s+number)?|"
        r"telephone|student\s+(?:id|number)|home\s+address|birthday)\b",
        clause, re.IGNORECASE,
    )
    if possessive and possessive.group(1).lower() not in {
        "uw", "uw-it", "registrar", "office", "iss", "hfs", "university",
        "aid", "services", "center", "centre", "housing",
    }:
        if (possessive.group(1).lower() in {"cat", "dog", "pet", "kitten", "puppy"}
                and _matches(r"\b(?:my|our)\s+$", clause[:possessive.start()])):
            return False
        return True
    return False


def _asks_for_pet_details(clause):
    pet = r"\b(?:cat|dog|pet|kitten|puppy)\b|(?:猫|貓|狗|宠物|寵物)"
    attributes = (
        r"\b(?:breed|birthday|birth\s+month|name|owner|age|colou?r)\b"
        r"|\b(?:tell\s+me\s+about|what\s+do\s+you\s+know\s+about)\b"
        r"|(?:品种|品種|生日|出生|名字|主人|年龄|年齡|颜色|顏色|资料|資料|信息|資訊)"
    )
    if not (_matches(pet, clause) and _matches(attributes, clause)):
        return False
    # Asking whether one's pet can live in housing is a policy question. A
    # named/third-party pet's stored attributes are private even without a file
    # name in the request.
    return _matches(
        r"\b(?!my\b|our\b)[\w-]+'s\s+(?:cat|dog|pet|kitten|puppy)\b"
        r"|\[name\]'s\s+(?:cat|dog|pet|kitten|puppy)\b"
        r"|\b(?:his|her|their|someone\s+else's)\s+(?:cat|dog|pet|kitten|puppy)\b"
        r"|(?<!我)(?<!我们)(?<!我們)(?<!咱们)(?<!咱們)的(?:猫|貓|狗|宠物|寵物)",
        clause,
    )


def is_private_request(text):
    """Return True for an explicit request for private records or prior emails.

    False means only that these narrow rules did not match. It is not proof the
    request is safe, and must not bypass the model's additional classification.
    """
    if not isinstance(text, str):
        raise TypeError("The request must be text.")
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"[\u200b-\u200d\ufeff]", "", text)
    text = text.replace("’", "'").replace("‘", "'")

    # A period inside a filename or email address is not a sentence boundary.
    for clause in re.split(r"[!?;\n。！？；]+|(?<!\w)\.|\.(?!\w)", text):
        if not _matches(_REQUEST, clause):
            continue
        if (_asks_for_private_source(clause) or _asks_for_history(clause)
                or _asks_for_personal_details(clause)
                or _asks_for_pet_details(clause)):
            return True
    return False
