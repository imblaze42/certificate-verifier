import { join } from "node:path";
import { homedir } from "node:os";

export const dataFolder = join(process.env.LOCALAPPDATA ?? homedir(), "CertificateVerifierDemo");
export const databasePath = join(dataFolder, "students.sqlite");
