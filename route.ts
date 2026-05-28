import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Job from "@/models/Job";
import { getInitialJobs } from "@/lib/seedData";
import { LocalDb } from "@/lib/localDb";
import { runJobCheckerSweep } from "@/services/checker";

export const dynamic = "force-dynamic";

const countryMap: { [key: string]: string } = {
  "germany": "DE", "🇩🇪": "DE", "de": "DE",
  "canada": "CA", "🇨🇦": "CA", "ca": "CA",
  "australia": "AU", "🇦🇺": "AU", "au": "AU",
  "uae": "AE", "united arab emirates": "AE", "🇦🇪": "AE", "ae": "AE", "dubai": "AE",
  "united kingdom": "GB", "uk": "GB", "gb": "GB", "england": "GB", "london": "GB", "🇬🇧": "GB",
  "japan": "JP", "🇯🇵": "JP", "jp": "JP",
  "netherlands": "NL", "🇳🇱": "NL", "nl": "NL", "holland": "NL", "amsterdam": "NL",
  "singapore": "SG", "🇸🇬": "SG", "sg": "SG",
  "ireland": "IE", "🇮🇪": "IE", "ie": "IE", "dublin": "IE",
  "poland": "PL", "🇵🇱": "PL", "pl": "PL",
  "new zealand": "NZ", "🇳🇿": "NZ", "nz": "NZ",
  "finland": "FI", "🇫🇮": "FI", "fi": "FI"
};

function normalizeCountryCode(countryStr: string): string {
  if (!countryStr) return "GB";
  const norm = countryStr.trim().toLowerCase();
  
  if (countryMap[norm]) return countryMap[norm];

  for (const [key, code] of Object.entries(countryMap)) {
    if (key.length > 2 && (norm.includes(key) || key.includes(norm))) {
      return code;
    }
  }

  for (const [key, code] of Object.entries(countryMap)) {
    if (norm.includes(key)) {
      return code;
    }
  }

  return countryStr.toUpperCase();
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const showAll = searchParams.get("showAll") === "true";
    const sweep = searchParams.get("sweep") === "true";
    const action = searchParams.get("action");

    if (sweep || action === "scan") {
      console.log("[API] Manual sweep triggered from admin panel (dryRun)...");
      const sweepResult = await runJobCheckerSweep(20, true); // dryRun = true
      return NextResponse.json({
        success: true,
        message: "Job checker scan completed successfully.",
        stats: {
          totalChecked: sweepResult.totalChecked,
          closedJobsDetected: sweepResult.closedCount,
          failedChecks: sweepResult.failedCount
        },
        closedJobs: sweepResult.results.filter(r => r.status === "closed")
      });
    }

    await connectToDatabase();

    if (global.useLocalFallback) {
      console.log("[LocalDB] MongoDB is offline. Loading jobs from local JSON fallback (jobs-db.json)...");
      const query = showAll ? {} : { status: "active" };
      const jobs = await LocalDb.find(query);
      const normalizedJobs = jobs.map((j: any) => ({
        ...j,
        country: normalizeCountryCode(j.country)
      }));
      return NextResponse.json({
        success: true,
        count: normalizedJobs.length,
        data: normalizedJobs
      });
    }

    // Fetch jobs
    const query = showAll ? {} : { status: "active" };
    const jobs = await Job.find(query).lean();
    const normalizedJobs = jobs.map((j: any) => ({
      ...j,
      country: normalizeCountryCode(j.country)
    }));

    return NextResponse.json({
      success: true,
      count: normalizedJobs.length,
      data: normalizedJobs
    });
  } catch (error: any) {
    console.error("API GET Jobs Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const id = searchParams.get("id");
    const idsStr = searchParams.get("ids");

    await connectToDatabase();

    if (idsStr) {
      const ids = idsStr.split(",");
      if (global.useLocalFallback) {
        console.log(`[LocalDB] Removing ${ids.length} jobs...`);
        const allJobs = await LocalDb.find({});
        const updatedJobs = allJobs.filter(j => !ids.includes(j.id));
        await LocalDb.insertMany(updatedJobs);
        return NextResponse.json({
          success: true,
          message: `Successfully removed ${ids.length} jobs from local database.`
        });
      } else {
        console.log(`[MongoDB] Removing ${ids.length} jobs...`);
        const result = await Job.deleteMany({ id: { $in: ids } });
        return NextResponse.json({
          success: true,
          message: `Successfully removed ${result.deletedCount} jobs from MongoDB database.`,
          deletedCount: result.deletedCount
        });
      }
    }

    if (id) {
      if (global.useLocalFallback) {
        console.log(`[LocalDB] Removing job ${id}...`);
        const allJobs = await LocalDb.find({});
        const updatedJobs = allJobs.filter(j => j.id !== id);
        await LocalDb.insertMany(updatedJobs);
        return NextResponse.json({
          success: true,
          message: `Successfully removed job ${id} from local database.`
        });
      } else {
        console.log(`[MongoDB] Removing job ${id}...`);
        const result = await Job.deleteOne({ id });
        return NextResponse.json({
          success: true,
          message: `Successfully removed job from MongoDB database.`,
          deletedCount: result.deletedCount
        });
      }
    }

    if (status === "closed") {
      if (global.useLocalFallback) {
        console.log("[LocalDB] Removing only closed local jobs...");
        const allJobs = await LocalDb.find({});
        const activeJobs = allJobs.filter(j => j.status !== "closed" && j.active !== false);
        const removedCount = allJobs.length - activeJobs.length;
        await LocalDb.insertMany(activeJobs);
        
        return NextResponse.json({
          success: true,
          message: `Successfully removed ${removedCount} closed jobs from local database.`
        });
      } else {
        console.log("[MongoDB] Removing only closed jobs in MongoDB...");
        const result = await Job.deleteMany({ $or: [{ status: "closed" }, { active: false }] });
        return NextResponse.json({
          success: true,
          message: `Successfully removed ${result.deletedCount} closed jobs from MongoDB database.`
        });
      }
    }

    if (global.useLocalFallback) {
      console.log("[LocalDB] Clearing all local jobs...");
      await LocalDb.insertMany([]);
    } else {
      console.log("[MongoDB] Clearing all jobs in MongoDB...");
      await Job.deleteMany({});
    }

    return NextResponse.json({
      success: true,
      message: "All jobs successfully cleared from the database!"
    });
  } catch (error: any) {
    console.error("API DELETE Jobs Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { id, status, active, country } = body;
    if (!id) {
      return NextResponse.json({ success: false, error: "Missing job ID" }, { status: 400 });
    }

    await connectToDatabase();

    const updateFields: any = { status, active };
    if (country) {
      updateFields.country = normalizeCountryCode(country);
    }

    if (global.useLocalFallback) {
      console.log(`[LocalDB] Updating job ${id}...`);
      await LocalDb.updateOne({ id }, { $set: updateFields });
    } else {
      console.log(`[MongoDB] Updating job ${id}...`);
      await Job.updateOne({ id }, { $set: updateFields });
    }

    return NextResponse.json({
      success: true,
      message: "Job updated successfully"
    });
  } catch (error: any) {
    console.error("API PUT Jobs Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    
    // Validate required fields
    const { title, company, country, city, industry, collar, experience, applyUrl } = body;
    if (!title || !company || !country || !applyUrl) {
      return NextResponse.json(
        { success: false, error: "Missing required fields: title, company, country, applyUrl are required" },
        { status: 400 }
      );
    }

    const jobData = {
      ...body,
      country: normalizeCountryCode(country),
      id: body.id || `j-user-${Date.now()}`,
      status: "active",
      active: true,
      posted: body.posted || new Date().toISOString().slice(0, 10),
      verifiedDate: body.verifiedDate || new Date().toISOString().slice(0, 10),
      lastCheckedAt: new Date()
    };

    await connectToDatabase();

    if (global.useLocalFallback) {
      console.log("[LocalDB] MongoDB offline. Creating new job in local JSON fallback...");
      await LocalDb.insert(jobData);
    } else {
      console.log("[MongoDB] Creating new job in MongoDB...");
      await Job.create(jobData);
    }

    return NextResponse.json({
      success: true,
      message: "Job created successfully",
      data: jobData
    });
  } catch (error: any) {
    console.error("API POST Job Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
