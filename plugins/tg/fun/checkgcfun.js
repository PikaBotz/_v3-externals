// "for:anya.v3:tg@>=3.1.0"

import { cmd } from "#core/plugins.js";
import func from "#core/utilities.js";
import { H, resolveTargets, displayName } from "#tg/utils.js";
import {
  FUN_CHECK_COMMANDS,
  randomPercent,
  randomTrait,
} from "../../shared/fun/checkgcfun.core.js";

export const install = {
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/fun/checkgcfun.core.js",
      path: "plugins/shared/fun/checkgcfun.core.js",
    },
  ],
};

const { b, code, quote, mention } = H;

async function resolveTelegramTargets(msg, args) {
  const isRandom = /\brandom\b/i.test(args.join(" "));
  if (isRandom) {
    try {
      const admins = await msg.telegram.getChatAdministrators(msg.chat);
      const humans = (admins || [])
        .map((a) => a.user)
        .filter((u) => u && !u.is_bot);
      if (humans.length > 0) {
        const picked = func.pickRandom(humans);
        return { targets: [{ id: String(picked.id), name: displayName(picked) }] };
      }
    } catch {
      // Fall through if admin listing is unavailable
    }
    return { targets: [{ id: msg.sender, name: msg.pushName || msg.sender }] };
  }

  const resolved = await resolveTargets(msg, args, { allowUnresolvedMention: true });
  return { targets: resolved };
}

export default [
  ...FUN_CHECK_COMMANDS.map(({ name, alias, react }) =>
    cmd(
      {
        name,
        alias: ["check" + name.split("check")[0], ...(alias || [])],
        react,
        category: "fun",
        platform: "TG",
        usage: "reply|@user|random",
        exp: 20,
        rule: 5,
        desc: `Check ${name.split("check")[0]} score of tagged/replied members.`,
      },
      async (_bot, msg, { args, prefix, command }) => {
        const { targets } = await resolveTelegramTargets(msg, args);
        if (!targets.length) {
          return {
            executed: false,
            metadata: await msg.html(
              `Tag or reply to a member!\n\n${quote(`or use ${prefix + command} random for a random pick.`)}`,
            ),
          };
        }

        const blocks = targets.map(
          (t) =>
            `👤 ${t.id ? mention(t.id, t.name) : b(t.name)}\n${code(`Probability : ${randomPercent()}%`)}`,
        );

        const cap = `${b(`${react} « ${name.toUpperCase()} » ${react}`)}\n\n${blocks.join("\n\n")}`;
        return { executed: true, metadata: await msg.html(cap) };
      },
    ),
  ),

  cmd(
    {
      name: "charactercheck",
      alias: ["checkcharacter", "characheck", "checkchara"],
      react: "🎭",
      category: "fun",
      platform: "TG",
      usage: "reply|@user|random",
      exp: 20,
      rule: 5,
      desc: "Check tagged/replied member's character trait & score.",
    },
    async (_bot, msg, { args, prefix, command }) => {
      const { targets } = await resolveTelegramTargets(msg, args);
      if (!targets.length) {
        return {
          executed: false,
          metadata: await msg.html(
            `Tag or reply to a member!\n\n${quote(`or use ${prefix + command} random for a random pick.`)}`,
          ),
        };
      }

      const blocks = targets.map(
        (t) =>
          `👤 ${t.id ? mention(t.id, t.name) : b(t.name)}\n${code(`Character : ${randomTrait()} (${randomPercent()}%)`)}`,
      );

      const cap = `${b("🎭 « CHARACTER CHECK » 🎭")}\n\n${blocks.join("\n\n")}`;
      return { executed: true, metadata: await msg.html(cap) };
    },
  ),
];
