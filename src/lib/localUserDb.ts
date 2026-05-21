import fs from "fs";
import path from "path";
import os from "os";

// Detect if we are running in a read-only serverless environment (like Vercel)
const isReadOnly = () => {
  return (
    process.env.VERCEL === "1" ||
    process.env.NOW_BUILDER === "1" ||
    !!process.env.AWS_LAMBDA_FUNCTION_VERSION ||
    process.cwd().startsWith("/var/task") ||
    process.cwd().startsWith("/var/runtime")
  );
};

// Get the resolved database file path
function getDbFilePath(filename: string): string {
  const originalPath = path.join(process.cwd(), filename);
  
  if (isReadOnly()) {
    const tempPath = path.join(os.tmpdir(), filename);
    // If the temporary file doesn't exist yet, try to initialize it from the read-only original file
    if (!fs.existsSync(tempPath)) {
      try {
        if (fs.existsSync(originalPath)) {
          fs.copyFileSync(originalPath, tempPath);
          console.log(`[LocalUserDb] Copied read-only database ${filename} to writeable path: ${tempPath}`);
        } else {
          console.log(`[LocalUserDb] Read-only database file ${filename} not found at default path, starting fresh at ${tempPath}`);
        }
      } catch (err: any) {
        console.error(`[LocalUserDb] Failed to copy database file ${filename} to temp:`, err.message);
      }
    }
    return tempPath;
  }
  
  return originalPath;
}

const USERS_DB_FILE = getDbFilePath("users-db.json");

export class LocalUserDb {
  private static getUsers(): any[] {
    if (!fs.existsSync(USERS_DB_FILE)) {
      // Default to empty array
      try {
        fs.writeFileSync(USERS_DB_FILE, JSON.stringify([], null, 2));
      } catch (err: any) {
        console.error("[LocalUserDb] Error writing initial USERS_DB_FILE:", err.message);
      }
      return [];
    }
    try {
      return JSON.parse(fs.readFileSync(USERS_DB_FILE, "utf-8"));
    } catch {
      return [];
    }
  }

  private static saveUsers(users: any[]) {
    fs.writeFileSync(USERS_DB_FILE, JSON.stringify(users, null, 2));
    
    // Also copy to public/ folder so Next.js static asset serving can read it if needed
    const publicPath = path.join(process.cwd(), "public", "users-db.json");
    try {
      fs.writeFileSync(publicPath, JSON.stringify(users, null, 2));
    } catch {}
  }

  static async find() {
    return this.getUsers();
  }

  static async upsert(uid: string, updateData: any) {
    const users = this.getUsers();
    const idx = users.findIndex(u => u.uid === uid);
    if (idx !== -1) {
      users[idx] = { 
        ...users[idx], 
        ...updateData, 
        updatedAt: new Date().toISOString() 
      };
    } else {
      users.unshift({
        uid,
        ...updateData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    this.saveUsers(users);
  }
}
