import { Document, Types } from "mongoose";

export interface GoogleUserInfo {
  id: string;
  email?: string;
  name?: string;
  picture?: string;
}

export interface ApiKeyDocument extends Document {
  orgId: Types.ObjectId;
  name: string;
  keyHash: string;
  keyPrefix: string;
  lastUsedAt: Date;
}