# /// script
# requires-python = ">=3.10"
# dependencies = ["pypinyin==0.55.0"]
# ///
"""Regenerate the ccXH dictionary in the Web locale table."""

import argparse
from pathlib import Path
import re

from pypinyin import Style, lazy_pinyin, load_phrases_dict

LOCALES = Path(__file__).resolve().parents[1] / "apps/web/src/locales.ts"
HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U000323af]+")
INITIAL = re.compile(r"^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])")
TONE = {"1": "\ue000", "2": "\ue001", "3": "\ue002", "4": "\ue003", "5": "※"}
TOKEN = re.compile(r"""//[^\n]*|/\*[\s\S]*?\*/|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`""")
PROTECTED = re.compile(r"\$?\{[^{}]*\}|\\(?:u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|.)")

# Readings whose context differs from the library's default dictionary.
PHRASES = {
    "刷新": [["shuā"], ["xīn"]],
    "消息": [["xiāo"], ["xi"]],
    "加载": [["jiā"], ["zài"]],
    "太长": [["tài"], ["cháng"]],
    "重试": [["chóng"], ["shì"]],
    "更换": [["gēng"], ["huàn"]],
    "来了": [["lái"], ["le"]],
    "不得": [["bù"], ["dé"]],
    "执行": [["zhí"], ["xíng"]],
}


def spell(syllable: str) -> str:
    letters, tone = syllable[:-1], syllable[-1]
    if tone not in TONE:
        raise ValueError(f"No tone for {syllable!r}")
    initial = INITIAL.match(letters)
    end = initial.end() if initial else 0
    return letters[:end] + letters[end:].upper() + TONE[tone]


def convert_han(match: re.Match[str]) -> str:
    return " ".join(
        spell(syllable)
        for syllable in lazy_pinyin(
            match[0], style=Style.TONE3, v_to_u=True, neutral_tone_with_five=True
        )
    )


def convert_literal(match: re.Match[str]) -> str:
    token = match[0]
    if token.startswith("/"):
        return token
    # Preserve interpolation expressions, replacement fields and escapes.
    parts = []
    start = 0
    for protected in PROTECTED.finditer(token):
        parts.append(HAN.sub(convert_han, token[start:protected.start()]))
        parts.append(protected[0])
        start = protected.end()
    parts.append(HAN.sub(convert_han, token[start:]))
    return "".join(parts)


def generate(source: str) -> str:
    zh = re.search(r"^const zhCN: Dictionary = \{\n(.*?)^\};$", source, re.M | re.S)
    cc = re.search(r"^const ccXH: Dictionary = \{\n.*?^\};$", source, re.M | re.S)
    if zh is None or cc is None:
        raise ValueError("Could not find the zhCN and ccXH dictionaries")
    contents = TOKEN.sub(convert_literal, zh[1])
    replacement = (
        "const ccXH: Dictionary = {\n"
        "  // Generated from zhCN by scripts/generate-cglish.py.\n"
        f"{contents}"
        "};"
    )
    return source[:cc.start()] + replacement + source[cc.end():]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check without writing")
    args = parser.parse_args()
    load_phrases_dict(PHRASES)
    source = LOCALES.read_text(encoding="utf-8")
    generated = generate(source)
    if args.check:
        if generated != source:
            parser.exit(1, "ccXH is out of date. Run uv run scripts/generate-cglish.py.\n")
    elif generated != source:
        LOCALES.write_text(generated, encoding="utf-8")
        print(f"Updated {LOCALES.relative_to(Path(__file__).resolve().parents[1])}")


if __name__ == "__main__":
    main()
