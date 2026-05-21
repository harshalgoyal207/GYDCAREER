import fs from "fs";
import path from "path";
import os from "os";
import { getInitialJobs } from "./seedData";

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
          console.log(`[LocalDb] Copied read-only database ${filename} to writeable path: ${tempPath}`);
        } else {
          console.log(`[LocalDb] Read-only database file ${filename} not found at default path, starting fresh at ${tempPath}`);
        }
      } catch (err: any) {
        console.error(`[LocalDb] Failed to copy database file ${filename} to temp:`, err.message);
      }
    }
    return tempPath;
  }
  
  return originalPath;
}

const DB_FILE = getDbFilePath("jobs-db.json");

export class LocalDb {
  private static getJobs(): any[] {
    console.log("[LocalDb] DB_FILE path resolved to:", DB_FILE);
    console.log("[LocalDb] DB_FILE exists:", fs.existsSync(DB_FILE));
    if (!fs.existsSync(DB_FILE)) {
      const initial = getInitialJobs();
      console.log("[LocalDb] Extracted initial jobs count:", initial.length);
      const initialized = initial.map(j => ({
        ...j,
        status: j.status || "active",
        active: j.active !== false
      }));
      try {
        fs.writeFileSync(DB_FILE, JSON.stringify(initialized, null, 2));
      } catch (err: any) {
        console.error("[LocalDb] Error writing initial DB_FILE:", err.message);
      }
      return initialized;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf-8"));
      console.log("[LocalDb] Parsed jobs from file. Total count:", parsed.length);
      return parsed;
    } catch (e: any) {
      console.error("[LocalDb] Exception parsing DB_FILE:", e.message);
      return [];
    }
  }

  private static saveJobs(jobs: any[]) {
    fs.writeFileSync(DB_FILE, JSON.stringify(jobs, null, 2));
    
    // Also copy to public/ folder so Next.js static asset serving can read it if needed
    const publicPath = path.join(process.cwd(), "public", "jobs-db.json");
    try {
      fs.writeFileSync(publicPath, JSON.stringify(jobs, null, 2));
    } catch {}
  }

  static async find(query: any = {}) {
    let jobs = this.getJobs();
    
    if (query.status) {
      if (query.status === "active") {
        jobs = jobs.filter(j => j.status === "active" && j.active !== false);
      } else {
        jobs = jobs.filter(j => j.status === query.status);
      }
    }
    return jobs;
  }

  static async updateOne(filter: { id: string }, update: any) {
    const jobs = this.getJobs();
    const idx = jobs.findIndex(j => j.id === filter.id);
    if (idx !== -1) {
      if (update.$set) {
        jobs[idx] = { ...jobs[idx], ...update.$set };
      }
      this.saveJobs(jobs);
      console.log(`[LocalDB] Updated job ${filter.id} status to ${jobs[idx].status}`);
    }
  }

  static async insertMany(docs: any[]) {
    this.saveJobs(docs);
  }

  static async insert(doc: any) {
    const jobs = this.getJobs();
    jobs.unshift(doc);
    this.saveJobs(jobs);
    return doc;
  }

  static async countDocuments() {
    if (!fs.existsSync(DB_FILE)) return 0;
    return this.getJobs().length;
  }
}
