import {existsSync,writeFileSync} from "node:fs";
import {randomBytes} from "node:crypto";
if(!existsSync(".env")) {
 writeFileSync(".env",`DATABASE_URL=postgresql://bimbel@127.0.0.1:55439/bimbel\nDIRECT_URL=postgresql://bimbel@127.0.0.1:55439/bimbel\nBETTER_AUTH_URL=http://localhost:3000\nBETTER_AUTH_SECRET=${randomBytes(32).toString("hex")}\nOWNER_EMAIL=owner@bimbel.test\nOWNER_PASSWORD=${randomBytes(18).toString("base64url")}\nOWNER_NAME=Pemilik Bimbel\nSEED_DEMO=true\nDEMO_TEACHER_PASSWORD=${randomBytes(18).toString("base64url")}\n`,{mode:0o600});
 console.log("Local .env created. Credentials are stored only in the ignored .env file.");
} else console.log("Existing .env retained.");
