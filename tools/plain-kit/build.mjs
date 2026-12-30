// node build.mjs : src/plain-kit.js와 가져온 코드를 plain-kit.js 하나로 묶는다
import { build } from "esbuild";
const banner = `/*! PlainKit. 아래 공개 코드(모두 MIT)를 담았다. 허락서 전문은 plain-kit-LICENSES.txt에 있다.
 * motion 15.0.3 (c) Framer B.V. / Motion
 * cmdk 1.1.1 command-score (c) Paco Coursey
 * react-dropzone utils (c) Param Aggarwal, attr-accept 4.0.1 (c) Andrey Okonetchnikov
 * 동작을 본떠 새로 쓴 것: radix-ui/primitives, magicuidesign/magicui
 */`;
await build({ entryPoints: ["src/plain-kit.js"], bundle: true, minify: true, format: "iife", globalName: "PlainKit", target: "chrome120", banner: { js: banner }, define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none", outfile: "../../app/plain-kit.js" });
