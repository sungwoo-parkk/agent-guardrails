import { readFileSync } from "node:fs";
import js from "@eslint/js";
import globals from "globals";

const { web = {} } = JSON.parse(readFileSync(new URL("../../guardrails.json", import.meta.url), "utf8"));

const asText = "Text from outside must never become HTML. Use textContent, value or setAttribute, and createElement for structure.";
const network = web.noNetwork ? ["fetch", "XMLHttpRequest", "WebSocket", "EventSource"] : [];
const storage = web.noStorage ? ["localStorage", "sessionStorage", "indexedDB"] : [];
const noNetwork = "This project's page code makes no network calls.";
const noStorage = "This project's page code stores nothing in the browser.";

export default [
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,jsx}"],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-globals": ["error",
        ...network.map(name => ({ name, message: noNetwork })),
        ...storage.map(name => ({ name, message: noStorage }))],
      "no-restricted-properties": ["error",
        ...["innerHTML", "outerHTML", "insertAdjacentHTML", "setHTMLUnsafe", "createContextualFragment", "srcdoc"]
          .map(property => ({ property, message: asText })),
        ...["write", "writeln"].map(property => ({ object: "document", property, message: asText })),
        ...(web.noNetwork ? [...network, "sendBeacon"] : []).map(property => ({ property, message: noNetwork })),
        ...storage.map(property => ({ property, message: noStorage }))]
    }
  }
];
