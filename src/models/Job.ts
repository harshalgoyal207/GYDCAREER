import mongoose, { Schema, Document } from "mongoose";

export interface IJob extends Document {
  id: string; // unique job identifier e.g., j-csv-1
  title: string;
  company: string;
  companyLogo: string;
  country: string;
  city: string;
  industry: string;
  collar: "white" | "blue";
  salaryMin: number;
  salaryMax: number;
  currency: string;
  visa: {
    sponsored: boolean;
    type: string;
    sponsorshipType: string;
    verified: boolean;
  };
  experience: string;
  ielts: boolean;
  pr: boolean;
  verifiedDate: string;
  description: string;
  requirements: string[];
  benefits: string[];
  posted: string;
  applyUrl: string;
  active: boolean;
  // Automatic Removal system properties
  status: "active" | "closed";
  lastCheckedAt?: Date;
  detectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const JobSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    company: { type: String, required: true },
    companyLogo: { type: String, default: "" },
    country: { type: String, required: true, index: true },
    city: { type: String, required: true },
    industry: { type: String, required: true, index: true },
    collar: { type: String, enum: ["white", "blue"], required: true },
    salaryMin: { type: Number, default: 0 },
    salaryMax: { type: Number, default: 0 },
    currency: { type: String, default: "USD" },
    visa: {
      sponsored: { type: Boolean, default: true },
      type: { type: String, required: true },
      sponsorshipType: { type: String, required: true },
      verified: { type: Boolean, default: false }
    },
    experience: { type: String, required: true },
    ielts: { type: Boolean, default: false },
    pr: { type: Boolean, default: false },
    verifiedDate: { type: String, required: true },
    description: { type: String, required: true },
    requirements: { type: [String], default: [] },
    benefits: { type: [String], default: [] },
    posted: { type: String, required: true },
    applyUrl: { type: String, required: true },
    active: { type: Boolean, default: true, index: true },
    // Auto-removal system fields
    status: { type: String, enum: ["active", "closed"], default: "active", index: true },
    lastCheckedAt: { type: Date },
    detectionReason: { type: String }
  },
  {
    timestamps: true
  }
);

// Prevent mongoose model compilation errors during Next.js hot reloads
const Job = mongoose.models.Job || mongoose.model<IJob>("Job", JobSchema);

export default Job;
