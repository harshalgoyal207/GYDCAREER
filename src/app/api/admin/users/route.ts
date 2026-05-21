import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import User from "@/models/User";
import { LocalUserDb } from "@/lib/localUserDb";

export async function GET() {
  try {
    await connectToDatabase();
    
    let users = [];
    if (global.useLocalFallback) {
      console.log("[LocalDB] MongoDB offline. Fetching users from local users-db.json...");
      users = await LocalUserDb.find();
      
      // Seed default candidates if empty so admin panel looks gorgeous initially
      if (users.length === 0) {
        users = [
          { uid: "u-1", name: "Rohan Sharma", email: "rohan@gmail.com", createdAt: new Date(Date.now() - 172800 * 1000).toISOString(), lastLogin: new Date().toISOString(), savedIds: ["j-csv-1", "j-csv-2"] },
          { uid: "u-2", name: "Priya Patel", email: "priya.patel@outlook.com", createdAt: new Date(Date.now() - 432000 * 1000).toISOString(), lastLogin: new Date(Date.now() - 86400 * 1000).toISOString(), savedIds: ["j-csv-3"] }
        ];
      }
    } else {
      console.log("[MongoDB] Fetching real registered users from MongoDB...");
      users = await User.find().sort({ createdAt: -1 });
    }

    return NextResponse.json({
      success: true,
      data: users
    });
  } catch (error: any) {
    console.error("Fetch Users API Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { uid, name, email, savedIds, lastLogin } = body;

    if (!uid) {
      return NextResponse.json({ success: false, error: "Missing required field: uid" }, { status: 400 });
    }

    await connectToDatabase();

    const updateData: any = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;
    if (savedIds) updateData.savedIds = savedIds;
    updateData.lastLogin = lastLogin ? new Date(lastLogin).toISOString() : new Date().toISOString();

    if (global.useLocalFallback) {
      console.log(`[LocalDB] Syncing user ${uid} locally...`);
      await LocalUserDb.upsert(uid, updateData);
    } else {
      console.log(`[MongoDB] Syncing user ${uid} to MongoDB...`);
      await User.findOneAndUpdate(
        { uid },
        { $set: updateData },
        { upsert: true, new: true }
      );
    }

    return NextResponse.json({
      success: true,
      message: "User synchronized successfully"
    });
  } catch (error: any) {
    console.error("Sync User API Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
