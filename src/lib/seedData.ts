import fs from "fs";
import path from "path";

export function getInitialJobs(): any[] {
  try {
    // Try to read from root or public folder
    let filePath = path.join(process.cwd(), "data.jsx");
    if (!fs.existsSync(filePath)) {
      filePath = path.join(process.cwd(), "public", "data.jsx");
    }

    if (!fs.existsSync(filePath)) {
      console.error("data.jsx not found at", filePath);
      return [];
    }

    const content = fs.readFileSync(filePath, "utf-8");
    
    // Find where INITIAL_JOBS is defined
    const startIndex = content.indexOf("const INITIAL_JOBS = [");
    if (startIndex === -1) {
      console.error("INITIAL_JOBS not found in data.jsx");
      return [];
    }

    // Find the closing bracket of INITIAL_JOBS array
    // We start parsing from the start of the array `[`
    const arrayStart = content.indexOf("[", startIndex);
    
    // Let's count brackets to find the end of the array
    let bracketCount = 0;
    let endIndex = -1;
    let inString = false;
    let stringChar = "";
    let isEscaped = false;

    for (let i = arrayStart; i < content.length; i++) {
      const char = content[i];

      if (isEscaped) {
        isEscaped = false;
        continue;
      }

      if (char === "\\") {
        isEscaped = true;
        continue;
      }

      if ((char === '"' || char === "'" || char === "`") && !inString) {
        inString = true;
        stringChar = char;
        continue;
      }

      if (char === stringChar && inString) {
        inString = false;
        continue;
      }

      if (inString) {
        continue;
      }

      if (char === "[") {
        bracketCount++;
      } else if (char === "]") {
        bracketCount--;
        if (bracketCount === 0) {
          endIndex = i;
          break;
        }
      }
    }

    if (endIndex === -1) {
      console.error("Matching closing bracket for INITIAL_JOBS not found");
      return [];
    }

    const arrayContent = content.substring(arrayStart, endIndex + 1);
    
    // Evaluate the array securely or parse it as JSON-like structure
    // Since it's a static file of objects, we can evaluate it via Function or parse it.
    // Using Function is clean and handles standard JS objects (e.g. key-unquoted, trailing commas) perfectly
    const parseJobs = new Function(`return ${arrayContent};`);
    return parseJobs();
  } catch (error) {
    console.error("Error extracting initial jobs:", error);
    return [];
  }
}
