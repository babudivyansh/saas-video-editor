// Makes the folder to upload to AWS CloudShell: scripts plus both graphics.
//   npx tsx prototypes/autopilot-graphics/aws-test/bundle.mjs <out-dir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeProject } from "../render.mjs";
import { SAMPLES } from "../samples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2]);
for (const name of ["title", "counter"]) writeProject(SAMPLES[name], path.join(out, "projects", name));
// CloudShell's bash needs LF even when git checked these out with CRLF.
for (const f of ["run.sh", "cleanup.sh"]) fs.writeFileSync(path.join(out, f), fs.readFileSync(path.join(here, f), "utf8").replace(/\r\n/g, "\n"));
