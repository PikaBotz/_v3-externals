// "for:anya.v3:wa@>=3.1.0"

import { cmd } from "#core/plugins.js";
import func from "#core/utilities.js";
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

function resolveWhatsAppMembers(msg, args, gc_metadata) {
  const isRandom = /random/i.test(args.join(" "));
  if (isRandom) {
    const participants = gc_metadata?.participants || [];
    if (participants.length < 3) {
      return { error: "*❎ Minimum 3 members required to use random pick.*" };
    }
    return { members: [func.pickRandom(participants.map((v) => v.id))] };
  }
  if (msg.mentions && msg.mentions.length > 0) return { members: msg.mentions };
  if (msg.quoted && msg.quoted.sender) return { members: [msg.quoted.sender] };
  return { members: [] };
}

export default [
  ...FUN_CHECK_COMMANDS.map(({ name, alias, react }) =>
    cmd(
      {
        name,
        alias: ["check" + name.split("check")[0], ...(alias || [])],
        react,
        category: "fun",
        usage: "members",
        exp: 20,
        rule: 5,
        desc: `Check ${name.split("check")[0]} score of the tagged members.`,
      },
      async (_AnyaBotV3, msg, { args, prefix, command, gc_metadata }) => {
        const { members, error } = resolveWhatsAppMembers(msg, args, gc_metadata);
        if (error) return { executed: false, metadata: await msg.reply(error) };
        if (!members.length) {
          return {
            executed: false,
            metadata: await msg.reply(`Tag a member!\n\n> _or use *${prefix + command} random* for a random pick._`),
          };
        }

        let cap = `*${react} « ${name.toUpperCase()} » ${react}*\n\n`;
        for (const m of members) {
          cap += `\`\`\`Name : @${m.split("@")[0]}\nProbability : ${randomPercent()}%\`\`\`\n\n`;
        }

        return {
          executed: true,
          metadata: await msg.reply(cap.trim(), { mentions: members }),
        };
      },
    ),
  ),

  cmd(
    {
      name: "charactercheck",
      alias: ["checkcharacter", "characheck", "checkchara"],
      react: "🎭",
      category: "fun",
      usage: "members",
      exp: 20,
      rule: 5,
      desc: "Check tagged/mentioned member's character score.",
    },
    async (_AnyaBotV3, msg, { args, prefix, command, gc_metadata }) => {
      const { members, error } = resolveWhatsAppMembers(msg, args, gc_metadata);
      if (error) return { executed: false, metadata: await msg.reply(error) };
      if (!members.length) {
        return {
          executed: false,
          metadata: await msg.reply(`Tag a member!\n\n> _or use *${prefix + command} random* for a random pick._`),
        };
      }

      let cap = `🇨 🇭 🇦 🇷 🇦 🇨 🇹 🇪 🇷\n\n`;
      for (const m of members) {
        cap += `\`\`\`Name : @${m.split("@")[0]}\nCharacter : ${randomTrait()} (${randomPercent()}%)\`\`\`\n\n`;
      }

      return {
        executed: true,
        metadata: await msg.reply(cap.trim(), { mentions: members }),
      };
    },
  ),
];
