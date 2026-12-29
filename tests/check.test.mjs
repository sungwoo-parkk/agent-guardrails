import assert from "node:assert/strict";
import test from "node:test";
import { configure, install, newProject, put, run } from "./project.mjs";

test("check.ps1 passes clean code and names every violation", () => {
  const project = newProject("app", {
    "lib/lib.csproj": '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>',
    "lib/A.cs": "public static class A { public static int One() => 1; }",
    "src/a.js": "document.body.textContent = 'x';\n",
    ".gitignore": "bin/\nobj/\n"
  });
  const installed = install(project, "dotnet", "web");
  assert.equal(installed.status, 0, installed.output);
  configure(project, { checks: { Build: "dotnet build lib --nologo -v quiet" }, web: { files: ["src/**/*.js"], noNetwork: true, noStorage: true } });
  const check = () => run("pwsh", ["-NoProfile", "-File", ".guardrails/check.ps1"], project);
  const clean = check();
  assert.equal(clean.status, 0, clean.output);

  put(project, "lib/B.cs", `using System.Threading.Tasks;
public static class B {
  public static int F(Task<int> t) { t.Wait(); t.Wait(5); return t.Result; }
  public static void G(System.Net.Http.HttpClientHandler h) { h.ServerCertificateCustomValidationCallback = null; }
}`);
  const js = ["document.body.innerHTML = '';", "document.write('');", "eval('1');", "fetch('/');", "navigator.sendBeacon('/');", "window.localStorage.clear();"];
  put(project, "src/b.js", js.join("\n"));
  put(project, "notes.md", "a \u2014 b");
  const broken = check();
  assert.equal(broken.status, 1);
  for (const name of ["Text", "Web lint", "Build"]) assert.match(broken.output, new RegExp(`FAIL  ${name}`));
  for (const symbol of ["Task.Wait()", "Task.Wait(int)", "Task<TResult>.Result", "ServerCertificateCustomValidationCallback"]) {
    assert.ok(broken.output.includes(`${symbol}' is banned`), symbol + "\n" + broken.output);
  }
  js.forEach((code, i) => assert.match(broken.output, new RegExp(`^\\s+${i + 1}:\\d+\\s+error`, "m"), code));
  assert.match(broken.output, /notes\.md:1/);
});
