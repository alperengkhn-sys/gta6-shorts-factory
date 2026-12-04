import { build } from "esbuild";
import JavaScriptObfuscator from "javascript-obfuscator";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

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
