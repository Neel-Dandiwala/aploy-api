import mongoose from 'mongoose';

const COLLECTION_NAME = 'pipelines';

export interface PipelineStepModel {
  id: string;
  type: 'model';
  name: string;
  deploymentId: string;
  inputMapping?: Record<string, string>;
  dependsOn?: string[];
}

export interface PipelineStepHttp {
  id: string;
  type: 'http';
  name: string;
  url: string;
  method: string;
  headers?: Record<string, string>;
  bodyMapping?: Record<string, string>;
  dependsOn?: string[];
}

export interface PipelineStepData {
  id: string;
  type: 'data';
  name: string;
  transform?: 'pass' | 'pick';
  pickKeys?: string[];
  dependsOn?: string[];
}

export interface PipelineStepRetrieve {
  id: string;
  type: 'retrieve';
  name: string;
  knowledgeBaseId: string;
  topK?: number;
  queryMapping?: string;
  dependsOn?: string[];
}

export type PipelineStep = PipelineStepModel | PipelineStepHttp | PipelineStepData | PipelineStepRetrieve;

const stepSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: { type: String, required: true, enum: ['model', 'http', 'data', 'retrieve'] },
    name: { type: String, required: true },
    deploymentId: { type: String },
    inputMapping: { type: mongoose.Schema.Types.Mixed },
    url: { type: String },
    method: { type: String },
    headers: { type: mongoose.Schema.Types.Mixed },
    bodyMapping: { type: mongoose.Schema.Types.Mixed },
    transform: { type: String },
    pickKeys: [String],
    knowledgeBaseId: { type: String },
    topK: { type: Number },
    queryMapping: { type: String },
    dependsOn: [String],
  },
  { _id: false }
);

const pipelineSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    steps: [stepSchema],
    inputSchema: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

pipelineSchema.index({ orgId: 1 });

export const Pipeline = mongoose.model('Pipeline', pipelineSchema, COLLECTION_NAME);
