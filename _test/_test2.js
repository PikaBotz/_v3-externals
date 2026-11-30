// "for:anya.v3:all@>=3.0.1"

import { cmd } from "#lib/index.js";
import * as cheerio from "cheerio";
import { getSecretMessage, calculateMath } from "../../shared/_test.helper.js";

export const install = {
  module: "test-package-v2-npm",
  files: [
    {
      url: "https://raw.githubusercontent.com/PikaBotz/_v3-externals/refs/heads/main/shared/_test.helper.js",
      path: "plugins/shared/_test.helper.js",
      force: true,
    },
  ],
};

export default [
  cmd(
    {
      name: "testexternal2",
      category: "owner",
      desc: "Tests shared dependency imports alongside auto-installed npm packages.",
      react: "🔗",
    },
    async (_c, msg) => {
      const $ = cheerio.load("<b>cheerio ok</b>");
      const msg1 = getSecretMessage();
      const msg2 = calculateMath(10, 50);
      return msg.reply(`${msg1}\n\n${msg2}\n${$("b").text()}`);
    },
  ),
];
