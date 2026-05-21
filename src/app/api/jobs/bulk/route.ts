import { NextResponse } from "next/server";
import connectToDatabase from "@/lib/mongodb";
import Job from "@/models/Job";
import { LocalDb } from "@/lib/localDb";

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function parseSalary(salaryStr: string) {
  let min = 0;
  let max = 0;
  let currency = "USD";

  if (!salaryStr || salaryStr.toLowerCase().includes("competitive")) {
    return { min: 0, max: 0, currency: "GBP" };
  }

  if (salaryStr.includes("€")) currency = "EUR";
  else if (salaryStr.includes("£")) currency = "GBP";
  else if (salaryStr.includes("$")) currency = "USD";

  // Extract numeric digits and dashes
  const cleaned = salaryStr.replace(/[^0-9–-]/g, "");
  const parts = cleaned.split(/[–-]/);

  if (parts.length === 2) {
    min = parseInt(parts[0], 10) || 0;
    max = parseInt(parts[1], 10) || 0;
  } else if (parts.length === 1) {
    min = parseInt(parts[0], 10) || 0;
    max = min;
  }

  return { min, max, currency };
}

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

function normalizeCountryCode(countryStr: string, flagStr: string): string {
  const normCountry = (countryStr || "").trim().toLowerCase();
  const normFlag = (flagStr || "").trim();

  if (countryMap[normCountry]) return countryMap[normCountry];
  if (countryMap[normFlag]) return countryMap[normFlag];

  for (const [key, code] of Object.entries(countryMap)) {
    if (key.length > 2 && (normCountry.includes(key) || key.includes(normCountry))) {
      return code;
    }
  }

  for (const [key, code] of Object.entries(countryMap)) {
    if (normFlag.includes(key) || normCountry.includes(key)) {
      return code;
    }
  }

  return (countryStr || "GB").toUpperCase();
}

export async function POST(req: Request) {
  try {
    const { csvText } = await req.json();
    if (!csvText) {
      return NextResponse.json({ success: false, error: "No CSV content provided" }, { status: 400 });
    }

    const lines = csvText.split(/\r?\n/).filter((l: string) => l.trim() !== "");
    if (lines.length <= 1) {
      return NextResponse.json({ success: false, error: "Empty or invalid CSV file" }, { status: 400 });
    }

    // Parse header to confirm columns mapping
    const headers = parseCSVLine(lines[0]);
    console.log("[CSV Import] Headers parsed:", headers);

    const jobsToInsert: any[] = [];

    for (let i = 1; i < lines.length; i++) {
      const row = parseCSVLine(lines[i]);
      if (row.length < headers.length) {
        continue; // skip malformed/empty lines
      }

      // Mapping matching columns from CSV
      // Headers: #,Job Title,Company,Location,Country,Flag,Visa Type,Salary,Experience Required,IELTS Required,PR Pathway,Sponsor Licence Confirmed,Posted Date,Days Ago,About the Role,Sponsorship Quote (Exact),Apply URL,Sector,Verification Status
      const title = row[1];
      const company = row[2];
      const city = row[3];
      const country = row[4];
      const flag = row[5];
      const visaTypeStr = row[6];
      const salaryStr = row[7];
      const expRequiredStr = row[8];
      const ieltsRequiredStr = row[9];
      const prStr = row[10];
      const licenseConfirmedStr = row[11];
      const postedStr = row[12];
      const aboutRole = row[14];
      const quoteStr = row[15];
      const applyUrl = row[16];
      const sector = row[17];
      const verificationStr = row[18];

      const { min: salaryMin, max: salaryMax, currency } = parseSalary(salaryStr);
      
      const ieltsVal = ieltsRequiredStr.toLowerCase();
      const ielts = ieltsVal.includes("required") && !ieltsVal.includes("not");

      const prVal = prStr.toLowerCase();
      const pr = prVal.includes("pathway") || prVal.includes("yes") || prVal.includes("permanent");

      const verified = verificationStr.toLowerCase().includes("verified");

      const requirements = [
        `Experience level: ${expRequiredStr}`,
        `Immigration route: ${visaTypeStr}`,
        `Sponsor license: ${licenseConfirmedStr}`,
        `IELTS: ${ieltsRequiredStr}`
      ];
      if (quoteStr) {
        requirements.push(`Official statement: "${quoteStr}"`);
      }

      // Generate clean unique job ID
      const cleanSlug = company.toLowerCase().replace(/[^a-z0-9]/g, "-") + "-" + i;
      const id = `j-csv-${cleanSlug}-${Date.now().toString(36)}`;

      const jobData = {
        id,
        title,
        company,
        companyLogo: "",
        country: normalizeCountryCode(country, flag),
        city,
        industry: sector || "Tech",
        collar: "white" as const,
        salaryMin,
        salaryMax,
        currency,
        visa: {
          sponsored: true,
          type: visaTypeStr,
          sponsorshipType: licenseConfirmedStr,
          verified
        },
        experience: expRequiredStr,
        ielts,
        pr,
        verifiedDate: postedStr || new Date().toISOString().split("T")[0],
        description: aboutRole,
        requirements,
        benefits: ["Visa Sponsorship Assisted", "Relocation Support Options"],
        posted: postedStr || new Date().toISOString().split("T")[0],
        applyUrl: applyUrl || "#",
        active: true,
        status: "active" as const
      };

      jobsToInsert.push(jobData);
    }

    await connectToDatabase();

    if (global.useLocalFallback) {
      console.log(`[LocalDB] Bulk importing ${jobsToInsert.length} jobs locally...`);
      const existing = await LocalDb.find();
      // Prepend newly uploaded jobs to showcase them at the very top!
      const merged = [...jobsToInsert, ...existing];
      await LocalDb.insertMany(merged);
    } else {
      console.log(`[MongoDB] Bulk importing ${jobsToInsert.length} jobs to MongoDB...`);
      // Insert all jobs matching uniqueness validation
      await Job.insertMany(jobsToInsert);
    }

    return NextResponse.json({
      success: true,
      count: jobsToInsert.length,
      message: `${jobsToInsert.length} jobs parsed and added successfully!`
    });
  } catch (error: any) {
    console.error("Bulk Import API Error:", error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
