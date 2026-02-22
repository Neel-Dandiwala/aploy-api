import mongoose from 'mongoose';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/aploy';

export async function connectDb(): Promise<void> {
  await mongoose.connect(MONGODB_URI);
  console.log('MongoDB connected');
}
