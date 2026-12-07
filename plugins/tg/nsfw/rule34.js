// "for:anya.v3:tg@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
import {
  b,
  code,
  esc,
  quote,
  summonedBy,
  withSummoner,
  cbReplyParams,
} from "#tg/utils.js";
import {
  VALID_TAGS,
  Rule34AuthError,
  resolveRule34Tag,
  searchValidTags,
  fetchRule34Post,
} from "#plugins/shared/nsfw/rule34.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/nsfw/rule34.core.js",
      path: "plugins/shared/nsfw/rule34.core.js",
    },
  ],
};

// Telegram callback_data is strictly capped at 64 bytes — cache long tags with short IDs
const tagCallbackCache = new Map();
let tagSeq = 0;

function encodeNextCallback(tag) {
  const direct = `r34:n:${tag}`;
  if (Buffer.byteLength(direct, "utf8") <= 64) return direct;
  const token = (++tagSeq).toString(36);
  tagCallbackCache.set(token, tag);
  if (tagCallbackCache.size > 500) {
    const oldest = tagCallbackCache.keys().next().value;
    if (oldest !== undefined) tagCallbackCache.delete(oldest);
  }
  return `r34:t:${token}`;
}

function decodeNextCallback(data) {
  if (data.startsWith("r34:n:")) return data.slice(6).trim();
  if (data.startsWith("r34:t:")) return tagCallbackCache.get(data.slice(6).trim()) || "";
  return "";
}

async function checkTgNsfwAllowed(isGroup, chatId, groupDoc, prefix = "/") {
  if (!isGroup) return { ok: true };

  const group =
    groupDoc ||
    (await global.db.get({ category: "GROUP.TG", id: String(chatId) })) ||
    {};

  const nsfwEnabled = Boolean(group.nsfw || group.allowNsfw);
  if (group.antiNsfw || !nsfwEnabled) {
    return {
      ok: false,
      html: `${esc(Cg.RESPONSE.nsfwDisabled)}\n\n${quote(`Admins can enable it using ${prefix}nsfw on.`)}`,
    };
  }

  return { ok: true };
}

function buildTgCaptionAndMarkup(tag, _res) {
  const lines = [
    // `🔞 ${b(`RULE34 • ${tag}`)}`,
    // ...(_res?.score !== undefined ? [`⭐ ${b("Score :")} ${esc(_res.score)}`] : []),
    // ...(_res?.source ? [`🔗 ${b("Source :")} ${esc(_res.source)}`] : []),
  ];
  const reply_markup = {
    inline_keyboard: [[{ text: "🔄 Next", callback_data: encodeNextCallback(tag) }]],
  };
  return { caption: lines.join("\n"), reply_markup };
}

async function sendTgRule34Command(msg, tag, groupDoc, prefix = "/") {
  const gate = await checkTgNsfwAllowed(msg.isGroup, msg.chatNum || msg.chat, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.html(gate.html),
    };
  }

  try {
    const res = await fetchRule34Post(tag, { platform: "TG" });
    const { caption, reply_markup } = buildTgCaptionAndMarkup(res.tag, res);
    const filename = `r34_${res.postId || Date.now()}.${res.ext || "jpg"}`;
    const basePayload = {
      filename,
      ...(caption ? { caption, parse_mode: "HTML" } : {}),
      reply_markup,
    };

    if (res.kind === "gif") {
      return {
        executed: true,
        metadata: await msg.reply({ animation: res.buffer, ...basePayload }, { has_spoiler: true }),
      };
    }

    if (res.kind === "video") {
      return {
        executed: true,
        metadata: await msg.reply({ video: res.buffer, ...basePayload }, { has_spoiler: true }),
      };
    }

    try {
      return {
        executed: true,
        metadata: await msg.reply({ photo: res.buffer, ...basePayload }, { has_spoiler: true }),
      };
    } catch {
      return {
        executed: true,
        metadata: await msg.reply({ document: res.buffer, ...basePayload }),
      };
    }
  } catch (err) {
    if (err instanceof Rule34AuthError || err?.code === "AUTH_REQUIRED") {
      return {
        executed: false,
        metadata: await msg.html(
          `⚠️ ${b("Rule34 API credentials missing!")}\n\n${quote("Set RULE34_API_KEY and RULE34_USER_ID in .env (from rule34.xxx -> Account -> Options -> API Access Credentials).")}`,
        ),
      };
    }
    global.logIt?.warn?.(`TG Rule34 '${tag}' failed: ${err?.message || err}`, { label: "[RULE34]" });
    return {
      executed: false,
      metadata: await msg.html(esc(Cg.RESPONSE.error)),
    };
  }
}

export default [
  cmd(
    {
      name: "rule34",
      alias: ["r34", "rule34xxx"],
      react: "🔞",
      category: "nsfw",
      platform: "TG",
      usage: "<tag>",
      desc: "Fetch random 18+ Rule34 artwork by tag (spoiler-blurred).",
      exp: 35,
    },
    async (_bot, msg, { args, group, prefix, command }) => {
      const query = args.join("_").trim();
      const resolved = resolveRule34Tag(query);

      if (!resolved.ok) {
        if (resolved.reason === "empty") {
          return {
            executed: false,
            metadata: await msg.html(
              `${esc(Cg.RESPONSE.invalidOption)}\n\n${quote(`Example: ${prefix}${command} tag_name`)}`,
            ),
          };
        }

        const suggestLine = resolved.suggestions?.length
          ? `\n\n${quote(`Did you mean: ${resolved.suggestions.join(", ")}`)}`
          : `\n\n${quote(`Search tags with ${prefix}r34tags <keyword>`)}`;

        return {
          executed: false,
          metadata: await msg.html(`${esc(Cg.RESPONSE.invalidOption)}${suggestLine}`),
        };
      }

      return sendTgRule34Command(msg, resolved.tag, group, prefix);
    },
  ),

  cmd(
    {
      name: "r34tags",
      alias: ["rule34tags"],
      react: "🏷️",
      category: "nsfw",
      platform: "TG",
      usage: "[search]",
      desc: "Browse or search configured Rule34 tags.",
      exp: 10,
    },
    async (_bot, msg, { args, prefix }) => {
      const q = args.join("_").trim();
      const res = searchValidTags(q, 35);

      if (res.total === 0) {
        return {
          executed: false,
          metadata: await msg.html(
            `🏷️ ${b("No tag whitelist configured")} — any Rule34 tag is accepted directly!\n\n${quote(`Example: ${prefix}r34 tag_name`)}`,
          ),
        };
      }

      if (res.matched === 0) {
        return {
          executed: false,
          metadata: await msg.html(esc(Cg.RESPONSE.invalidOption)),
        };
      }

      const list = res.items.map((t, i) => `${i + 1}. ${code(t)}`).join("\n");
      const more = res.matched > res.items.length
        ? `\n\n${quote(`Showing ${res.items.length} of ${res.matched} matching tags. Narrow with ${prefix}r34tags <keyword>.`)}`
        : "";

      return {
        executed: true,
        metadata: await msg.html(
          `🏷️ ${b(`RULE34 TAGS (${res.matched}/${VALID_TAGS.length})`) }\n\n${list}${more}`,
        ),
      };
    },
  ),

  cmd({ on: "callback_query", platform: "TG" }, async (_bot, ctx, { data }) => {
    if (!data || (!data.startsWith("r34:n:") && !data.startsWith("r34:t:"))) return;
    const rawTag = decodeNextCallback(data);
    const resolved = rawTag ? resolveRule34Tag(rawTag) : { ok: false };
    const chat = ctx.callbackQuery?.message?.chat;
    const chatId = chat?.id;
    if (!resolved.ok || chatId === undefined) {
      return ctx.answerCbQuery().catch(() => null);
    }

    const isGroup = chat?.type === "group" || chat?.type === "supergroup";
    const gate = await checkTgNsfwAllowed(isGroup, chatId, null, "/");
    if (!gate.ok) {
      return ctx.answerCbQuery(Cg.RESPONSE.nsfwDisabled, { show_alert: true }).catch(() => null);
    }

    await ctx.answerCbQuery("🔞 Fetching next...").catch(() => null);

    try {
      const res = await fetchRule34Post(resolved.tag, { platform: "TG" });
      const { caption, reply_markup } = buildTgCaptionAndMarkup(res.tag, res);
      const html = caption ? withSummoner(ctx.from, caption) : summonedBy(ctx.from);
      const filename = `r34_${res.postId || Date.now()}.${res.ext || "jpg"}`;
      const extra = {
        ...(html ? { caption: html, parse_mode: "HTML" } : {}),
        reply_markup,
        has_spoiler: true,
        ...cbReplyParams(ctx),
      };

      if (res.kind === "gif") {
        await ctx.telegram.sendAnimation(chatId, { source: res.buffer, filename }, extra);
        return;
      }

      if (res.kind === "video") {
        await ctx.telegram.sendVideo(chatId, { source: res.buffer, filename }, extra);
        return;
      }

      try {
        await ctx.telegram.sendPhoto(chatId, { source: res.buffer, filename }, extra);
      } catch {
        const { has_spoiler: _omit, ...docExtra } = extra;
        await ctx.telegram.sendDocument(chatId, { source: res.buffer, filename }, docExtra);
      }
    } catch (err) {
      const errText =
        err instanceof Rule34AuthError || err?.code === "AUTH_REQUIRED"
          ? `⚠️ ${b("Rule34 API credentials missing!")}`
          : esc(Cg.RESPONSE.error);
      await ctx.telegram
        .sendMessage(chatId, withSummoner(ctx.from, errText), {
          parse_mode: "HTML",
          ...cbReplyParams(ctx),
        })
        .catch(() => {});
    }
  }),
];
