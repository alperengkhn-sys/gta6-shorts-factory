import { build } from "esbuild";
import JavaScriptObfuscator from "javascript-obfuscator";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync=promisify(execFile);
const outputDir = resolve("dist");
await mkdir(outputDir,{recursive:true});

for (const entry of ["server","worker"]) {
  const result = await build({
    entryPoints: [`src/${entry}.mjs`],
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    target: "node22",
    minify: true,
    sourcemap: false,
    legalComments: "none",
    write: false
  });
  const source = result.outputFiles[0].text;
  const obfuscated = JavaScriptObfuscator.obfuscate(source,{
    compact:true,
    controlFlowFlattening:false,
    deadCodeInjection:false,
    debugProtection:false,
    disableConsoleOutput:false,
    identifierNamesGenerator:"hexadecimal",
    renameGlobals:false,
    rotateStringArray:true,
    stringArray:true,
    stringArrayThreshold:0.55,
    stringArrayEncoding:["base64"],
    simplify:true,
    sourceMap:false,
    selfDefending:false
  }).getObfuscatedCode();
  const destination = resolve(outputDir,`${entry}.mjs`);
  await writeFile(destination,obfuscated+"\n",{encoding:"utf8",mode:0o644});
  console.log(`Built protected runtime bundle: dist/${entry}.mjs (${Buffer.byteLength(obfuscated)} bytes)`);
}

const sourcePackage=JSON.parse(await readFile(resolve("package.json"),"utf8"));
const runtimePackage={
  name:sourcePackage.name,
  version:sourcePackage.version,
  private:true,
  type:"module",
  engines:sourcePackage.engines||{node:">=22"},
  scripts:{start:"node dist/server.mjs",worker:"node dist/worker.mjs"},
  dependencies:sourcePackage.dependencies
};
await writeFile(resolve(outputDir,"package.json"),JSON.stringify(runtimePackage,null,2)+"\n",{encoding:"utf8",mode:0o644});
await execFileAsync("npm",["install","--package-lock-only","--omit=dev","--no-audit","--no-fund"],{
  cwd:outputDir,
  timeout:180000,
  maxBuffer:8*1024*1024
});
console.log("Generated customer runtime dependency lock: dist/package-lock.json");
