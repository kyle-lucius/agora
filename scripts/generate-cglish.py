# /// script
# requires-python = ">=3.10"
# dependencies = ["pypinyin==0.55.0"]
# ///
"""Regenerate the ccXH dictionary in the Web locale table."""

import argparse
import json
from pathlib import Path
import re

from pypinyin import Style, lazy_pinyin, load_phrases_dict

LOCALES = Path(__file__).resolve().parents[1] / "apps/web/src/locales.ts"
HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U000323af]+")
INITIAL = re.compile(r"^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])")
TONE = {"1": "\ue000", "2": "\ue001", "3": "\ue002", "4": "\ue003", "5": "※"}
TOKEN = re.compile(r"""//[^\n]*|/\*[\s\S]*?\*/|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`""")
PROTECTED = re.compile(r"\$?\{[^{}]*\}|\\(?:u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|.)")
ENGLISH = re.compile(r"[./]?[A-Za-z][A-Za-z0-9]*(?:[+-][A-Za-z0-9]+)*(?: +[A-Za-z][A-Za-z0-9]*(?:[+-][A-Za-z0-9]+)*)*")

# Shorter Chinese source text for Cglish, where each syllable takes more space.
SHORT_COPY = {
    "confirmPrivateShare": "分享 {name} 到 {chat}？收到邀请可免密码加入。",
    "shareConfirmationRequired": "频道已加密。请重新分享。",
    "connectIntro": "连接局域网 Host。",
    "hostPortHint": "端口可省。默认 {port}。",
    "hostFingerprint": "指纹码",
    "fingerprintHint": "当面核对指纹码。",
    "reloadCrypto": "再加载加密组件",
    "loadingCrypto": "加载加密组件…",
    "verified": "Host 已验证。身份仅在此页使用。",
    "passcodeHint": "专用口令至少 16 字符。同名同口令即同一身份。",
    "takeoverIntro": "此身份已在线。",
    "takeoverHint": "接管将断开旧连接，并进入 ${hubName}。",
    "connecting": "验证 Host…",
    "authenticating": "验证身份…",
    "footer": "口令仅留在此页",
    "history": "实时消息。Host 不留聊天记录。",
    "attachFile": "附件（限 5 MiB）",
    "attachmentUnavailable": "此页已无该文件。",
    "attachmentTooLarge": "文件上限 5 MiB。",
    "attachmentBusy": "上传繁忙，请重试。",
    "attachmentInterrupted": "传输中断，请重试。",
    "messageTooLong": "消息太长，请缩短。",
    "downloadIntro": "开 Host，在局域网聊天。",
    "startHost": "启动与邀请",
    "startInstructions": "默认端口 {port}。启动后显示地址。",
    "windowsLaunch": "双击启动。带参数时用 PowerShell。",
    "linuxLaunch": "在下载目录执行：",
    "keepHostOpen": "保持 Host 开启。按 Ctrl+C 停止。",
    "customListen": "换端口：加 {option}。",
    "inviteInstructions": "当面分享地址和指纹。关闭 Host 会清空会话。",
    "invalidAddress": "请输入有效 IP。端口可省。",
    "invalidFingerprint": "请输入 8 位指纹码。",
    "invalidNameLength": "用户名限 96 字节。",
    "invalidPasscodeLength": "口令至少 16 字符，至多 512 字节。",
    "invalidChannelName": "频道名限 96 字节。",
    "invalidChannelDescription": "简介限一行、160 字节。",
    "invalidChannelPassword": "密码限 128 字节。",
    "cryptoUnavailable": "加密不可用，请刷新。",
    "connectionTimeout": "连接超时。检查地址和网络权限。",
    "authTimeout": "验证超时，请重连。",
    "connectFailed": "连接失败。检查 Host、地址和网络权限。",
    "connectionClosed": "连接已断开，请重连。",
    "fingerprintMismatch": "指纹不符，已断开。",
    "staleTakeover": "会话已变，请重连。",
    "takeoverRateLimited": "接管太频繁，请稍后重试。",
    "hostError": "Host 请求失败。",
    "directQueued": "待对方上线",
    "directQueueFull": "待投递已满。对方上线后重试。",
    "noChannelsFound": "暂无可订阅频道。",
    "confirmLeave": "退出 {name}？仅两人时会解散。",
    "leaveOwnerTransfer": "自动转给最早加入的剩余成员。",
    "editMemberTitle": "设头衔",
    "memberTitleColor": "底色",
    "invalidChannelTitle": "头衔限一行、64 字节。",
    "keepChannelPassword": "保留密码",
    "resetMembers": "其他成员须再订阅",
    "confirmKick": "踢出 {name}？对方仍可订阅。",
    "confirmBan": "封禁 {name}？解封前无法订阅。",
    "confirmUnban": "解封 {name}？对方可重新订阅。",
    "incompatibleProtocol": "协议不匹配，请换配套版本。",
    "ownerRequired": "仅频道主可操作。",
    "passwordUnchanged": "须先更改密码。",
    "invalidMember": "无法对该成员操作。",
    "confirmDisconnect": "断开连接？会退出所有频道并清空本页消息。",
    "resetMembersHint": "保存后移出其他成员。",
    "moderationClosesChannel": "移出后只剩一人，频道会解散。",
    "noticePasswordReset": "「{name}」已改密码，请再订阅。",
    "noticeChannelClosed": "「{name}」人数不足，已解散。",
    "reactionUnavailable": "这条消息已无法回应。",
    "reactionLimit": "回应人数已满。",
    "hostOutdated": "Host {host} 已过时。请换 {web} 或新版后重连。",
    "hostVersionUnavailable": "Host 版本未知。请换 {web} 或新版后重连。",
    "originalUnavailable": "找不到原消息",
    "unreadMention": "{count} 条未读，有提及",
    "invalidMention": "提及无效，请重选成员。",
    "mentionUnavailable": "成员已离开。请移除提及或重选。",
    "confirmTransferOwner": "让 {name} 立即成为频道主？",
    "confirmMute": "禁言 {name}？仍可读消息。",
    "channelMuted": "禁言中，暂不能发送。",
    "invalidMuteDuration": "请从列表选时长。",
    "muteLimit": "禁言人数已满。",
}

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


def convert_literal(token: str, hub_name: str) -> str:
    if token.startswith("/"):
        return token
    delimiter = token[0]
    quote = '\\"' if delimiter == '"' else '"'

    def convert_text(text: str) -> str:
        # Quote the source's English before adding any Pinyin letters.
        text = ENGLISH.sub(lambda english: quote + english[0].lower() + quote, text)
        return HAN.sub(convert_han, text)

    # Preserve interpolation expressions, replacement fields and escapes.
    parts = []
    start = 0
    body = token[1:-1]
    for protected in PROTECTED.finditer(body):
        parts.append(convert_text(body[start:protected.start()]))
        parts.append(quote + hub_name.lower() + quote if protected[0] == "${hubName}" else protected[0])
        start = protected.end()
    parts.append(convert_text(body[start:]))
    return delimiter + "".join(parts) + delimiter


def generate(source: str) -> str:
    zh = re.search(r"^const zhCN: Dictionary = \{\n(.*?)^\};$", source, re.M | re.S)
    cc = re.search(r"^const ccXH: Dictionary = \{\n.*?^\};$", source, re.M | re.S)
    hub_name = re.search(r"^const hubName = '([^']+)';$", source, re.M)
    if zh is None or cc is None or hub_name is None:
        raise ValueError("Could not find the locale dictionaries or the Agora Hub name")
    unused = set(SHORT_COPY)

    def convert_entry(match: re.Match[str]) -> str:
        token = match[0]
        line_start = match.string.rfind("\n", 0, match.start()) + 1
        key = re.search(r"(\w+):\s*$", match.string[line_start:match.start()])
        if not token.startswith("/") and key and key[1] in SHORT_COPY:
            short = SHORT_COPY[key[1]]
            if sorted(PROTECTED.findall(token)) != sorted(PROTECTED.findall(short)):
                raise ValueError(f"Short Cglish text changes placeholders for {key[1]}")
            unused.discard(key[1])
            # Keep interpolation for a template literal and encode ordinary strings.
            token = f"`{short}`" if token.startswith("`") else json.dumps(short, ensure_ascii=False)
        return convert_literal(token, hub_name[1])

    contents = TOKEN.sub(convert_entry, zh[1])
    if unused:
        raise ValueError(f"Unknown Cglish text overrides: {', '.join(sorted(unused))}")
    contents = re.sub(r'^  lobby: hubName,', lambda _: f"""  lobby: '"{hub_name[1].lower()}"',""", contents, flags=re.M)
    replacement = (
        "const ccXH: Dictionary = {\n"
        "  // Generated from zhCN and shorter copy in scripts/generate-cglish.py.\n"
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
