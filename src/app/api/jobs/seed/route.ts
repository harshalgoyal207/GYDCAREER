import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Job from "@/models/Job";
import { getInitialJobs } from "@/lib/seedData";

export async function POST() {
  try {
    await connectToDatabase();

    console.log("Forcing re-seed of jobs collection...");
    const initialJobs = getInitialJobs();
    
    if (initialJobs.length === 0) {
      return NextResponse.json(
        { success: false, error: "No initial jobs found in data.jsx to seed." },
        { status: 400 }
      );
    }

    // Delete existing jobs
    await Job.deleteMany({});
    
    // Insert new ones
    const jobsToInsert = initialJobs.map(job => ({
      ...job,
      status: "active",
      active: true
    }));
    await Job.insertMany(jobsToInsert);

    console.log(`Successfully re-seeded ${initialJobs.length} jobs.`);
    return NextResponse.json({
      success: true,
      message: `Successfully seeded ${initialJobs.length} jobs from data.jsx. Existing database cleared.`
    });
  } catch (error: any) {
    console.error("API Seed Jobs Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}
