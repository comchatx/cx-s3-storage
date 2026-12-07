import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { pi: unknown; files: unknown; comchatx: { skills: Record<string, unknown>; prompts: Record<string, { zh: string }> } };
const scratches: string[] = [];
afterEach(() => { for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true }); });

const walk = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]));

it("the pinned pi lists the package's skills as its manifest names them, and its templates, with nothing it could not read", async () => {
  const home = mkdtempSync(join(tmpdir(), "pi-package-"));
  scratches.push(home);
  const agentDir = join(home, "agent");
  const cwd = join(home, "project");
  for (const directory of [agentDir, cwd]) mkdirSync(directory);
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always", packages: [ROOT] }));
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir) });
  await loader.reload();
  const { skills, diagnostics } = loader.getSkills();
  expect(diagnostics).toEqual([]);
  expect(manifest.pi).toEqual({ skills: ["./skills"], prompts: ["./prompts"] });
  // The Plugins page names a package's skills from its `comchatx` field alone.
  expect(skills.map((skill) => skill.name).sort()).toEqual(Object.keys(manifest.comchatx.skills).sort());
  for (const skill of skills) expect(skill.description.trim(), skill.name).not.toBe("");
  // Try it puts a template's description in the box, in Chinese from the `comchatx` field: it is the template's own sentence, which `/<name>` sends.
  const { prompts, diagnostics: unread } = loader.getPrompts();
  expect(unread).toEqual([]);
  expect(prompts.map((prompt) => prompt.name).sort()).toEqual(Object.keys(manifest.comchatx.prompts).sort());
  for (const prompt of prompts) {
    expect(prompt.content.trim(), prompt.name).toBe(`${prompt.description} $@`);
    expect(manifest.comchatx.prompts[prompt.name]?.zh, prompt.name).toMatch(/[一-鿿]/);
  }
});

it("ships its skills, its templates, its READMEs and its license, and nothing else", () => {
  type Packed = { files: { path: string }[] };
  // npm 11 answers a list of packs and npm 12 an object keyed by the package's name.
  const answer = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" })) as Packed[] | Record<string, Packed>;
  const packed = Array.isArray(answer) ? answer : Object.values(answer);
  const shipped = ["skills", "prompts"].flatMap((directory) => walk(join(ROOT, directory)).map((path) => relative(ROOT, path)));
  expect(packed[0]!.files.map((file) => file.path).sort()).toEqual(["LICENSE", "README.md", "README.zh-CN.md", "package.json", ...shipped].sort());
  expect(manifest.files).toEqual(["skills", "prompts", "README.zh-CN.md"]);
});

it("words each of the six fields the gate's manifest declares with a label in both languages, and a help line in both where it has one", () => {
  type Words = { en: string; zh: string };
  const fields = (manifest.comchatx as unknown as { source: { fields: Record<string, { label: Words; help?: Words }> } }).source.fields;
  expect(Object.keys(fields)).toEqual(["endpoint", "bucket", "region", "key_id", "secret_key", "public_base"]);
  for (const [field, { label, help, ...rest }] of Object.entries(fields)) {
    expect(rest, field).toEqual({});
    for (const words of [label, ...(help === undefined ? [] : [help])]) {
      expect(Object.keys(words).sort(), field).toEqual(["en", "zh"]);
      expect([words.en.trim(), words.zh.trim()].every((one) => one !== ""), field).toBe(true);
    }
  }
  expect(Object.entries(fields).filter(([, words]) => words.help === undefined).map(([field]) => field)).toEqual(["bucket", "secret_key"]);
});

it("the card line, its Chinese and the settings labels are the signed words, and each README has no title, since the page prints the name", () => {
  const field = manifest.comchatx as unknown as { about: string; description?: unknown; source: { fields: Record<string, { label: { en: string; zh: string } }> } };
  expect((manifest as unknown as { description: string }).description).toBe("Stores your images in your own bucket, with links for listings.");
  expect(field.about).toBe("把商品图片存进你自己的存储桶，生成 listing 用的链接。");
  expect(field.description).toBeUndefined();
  expect(field.source.fields["key_id"]!.label).toEqual({ en: "Access key ID", zh: "Access key ID" });
  expect(field.source.fields["secret_key"]!.label).toEqual({ en: "Secret access key", zh: "Secret access key" });
  for (const readme of ["README.md", "README.zh-CN.md"]) expect(readFileSync(join(ROOT, readme), "utf8"), readme).not.toMatch(/^# /m);
});

it("the card's name is comchatx.name, the one signed on 2026-11-11", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { name?: unknown; nameZh?: unknown } }).comchatx;
  expect(field.name).toBe("S3 File Storage");
  expect(field.nameZh).toBe("S3 文件存储");
});
