// "for:anya.v3:wa@>=3.1.0"
import Cg from "../../../config.js";
import { cmd } from "#core/plugins.js";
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

async function checkWaNsfwAllowed(msg, groupDoc, prefix = "/") {
  if (!msg.isGroup) return { ok: true };

  const group =
    groupDoc ||
    (await global.db.get({ category: "GROUP.WA", id: msg.chatNum })) ||
    {};

  const nsfwEnabled = Boolean(group.nsfw || group.allowNsfw);
  if (group.antiNsfw || !nsfwEnabled) {
    return {
      ok: false,
      reason: `${Cg.RESPONSE.nsfwDisabled}\n\n> _Admins can enable it using \`${prefix}nsfw on\`._`,
    };
  }

  return { ok: true };
}

async function sendWaRule34Post(msg, tag, groupDoc, prefix = "/") {
  const gate = await checkWaNsfwAllowed(msg, groupDoc, prefix);
  if (!gate.ok) {
    return {
      executed: false,
      metadata: await msg.reply(gate.reason),
    };
  }

  try {
    const res = await fetchRule34Post(tag, { platform: "WA" });
    const captionLines = [
      // `🔞 *RULE34 • ${res.tag}*`,
      // ...(res.score !== undefined ? [`⭐ *Score :* ${res.score}`] : []),
      // ...(res.source ? [`🔗 *Source :* ${res.source}`] : []),
      `_*Reply with a number below:*_`,
      `\`1️⃣\` Next`,
      "",
      `> _r34:${res.tag}_`,
    ];
    const caption = captionLines.join("\n");

    if (res.kind === "video") {
      return {
        executed: true,
        metadata: await msg.reply({
          video: res.buffer,
          mimetype: res.mime,
          caption,
        }),
      };
    }

    return {
      executed: true,
      metadata: await msg.reply({
        image: res.buffer,
        mimetype: res.mime,
        caption,
      }),
    };
  } catch (err) {
    if (err instanceof Rule34AuthError || err?.code === "AUTH_REQUIRED") {
      return {
        executed: false,
        metadata: await msg.reply(
          "⚠️ *Rule34 API credentials missing!*\n\n> _Set `RULE34_API_KEY` and `RULE34_USER_ID` in `.env` (get them from rule34.xxx → Account → Options → API Access Credentials)._",
        ),
      };
    }
    global.logIt?.warn?.(`WA Rule34 '${tag}' failed: ${err?.message || err}`, { label: "[RULE34]" });
    return {
      executed: false,
      metadata: await msg.reply(Cg.RESPONSE.error),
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
      usage: "<tag>",
      desc: "Fetch random 18+ Rule34 artwork by tag.",
      exp: 35,
    },
    async (_AnyaBotV3, msg, { args, group, prefix, command }) => {
      const query = args.join("_").trim();
      const resolved = resolveRule34Tag(query);

      if (!resolved.ok) {
        if (resolved.reason === "empty") {
          return {
            executed: false,
            metadata: await msg.reply(
              `${Cg.RESPONSE.invalidOption}\n\n> _Example: \`${prefix}${command} tag_name\`_`,
            ),
          };
        }

        const suggestLine = resolved.suggestions?.length
          ? `\n\n> _Did you mean: ${resolved.suggestions.map((s) => `\`${s}\``).join(", ")}_`
          : `\n\n> _Search tags with \`${prefix}r34tags <keyword>\`_`;

        return {
          executed: false,
          metadata: await msg.reply(`${Cg.RESPONSE.invalidOption}${suggestLine}`),
        };
      }

      return sendWaRule34Post(msg, resolved.tag, group, prefix);
    },
  ),

  cmd(
    {
      name: "r34tags",
      alias: ["rule34tags"],
      react: "🏷️",
      category: "nsfw",
      usage: "[search]",
      desc: "Browse or search configured Rule34 tags.",
      exp: 10,
    },
    async (_AnyaBotV3, msg, { args, prefix }) => {
      const q = args.join("_").trim();
      const res = searchValidTags(q, 35);

      if (res.total === 0) {
        return {
          executed: false,
          metadata: await msg.reply(
            `🏷️ *No tag whitelist configured* — any Rule34 tag is accepted directly!\n\n> _Example: \`${prefix}r34 tag_name\`_`,
          ),
        };
      }

      if (res.matched === 0) {
        return {
          executed: false,
          metadata: await msg.reply(Cg.RESPONSE.invalidOption),
        };
      }

      const list = res.items.map((t, i) => `${i + 1}. \`${t}\``).join("\n");
      const more = res.matched > res.items.length
        ? `\n\n> _Showing ${res.items.length} of ${res.matched} matching tags. Narrow with \`${prefix}r34tags <keyword>\`._`
        : "";

      return {
        executed: true,
        metadata: await msg.reply(
          `🏷️ *RULE34 TAGS (${res.matched}/${VALID_TAGS.length})*\n\n${list}${more}`,
        ),
      };
    },
  ),

  // Self-contained `1` reply shortcut for "Next" (enforces group nsfw & antiNsfw)
  cmd({ on: "text" }, async (_AnyaBotV3, msg, { group }) => {
    if (String(msg.body || "").trim() !== "1") return;
    if (!msg.quoted?.fromMe) return;
    const quotedText = String(msg.quoted.body || msg.quoted.text || "");
    const match = quotedText.match(/_r34:([^_\s]+)_/i);
    if (!match?.[1]) return;

    const resolved = resolveRule34Tag(match[1]);
    if (!resolved.ok) return;
    await sendWaRule34Post(msg, resolved.tag, group);
  }),
];
