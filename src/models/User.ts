import mongoose, { Schema, Document } from "mongoose";

export interface IUser extends Document {
  uid: string;
  name: string;
  email: string;
  savedIds: string[];
  lastLogin?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema: Schema = new Schema(
  {
    uid: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    savedIds: { type: [String], default: [] },
    lastLogin: { type: Date }
  },
  {
    timestamps: true
  }
);

// Prevent compile errors on Next.js dev server reloads
const User = mongoose.models.User || mongoose.model<IUser>("User", UserSchema);
export default User;
