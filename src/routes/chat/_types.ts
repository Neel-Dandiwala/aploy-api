export interface CallOwnApiResult {
  status: number;
  data: unknown;
}

export interface ChatRequestBody {
  messages?: Array<{ role: string; content: string }>;
  openai_api_key?: string;
}

export interface ToolArgs {
  name?: string;
  description?: string;
  base_model?: string;
  objective?: string;
  source_type?: string;
  bucket?: string;
  prefix?: string;
  schema_ref?: string;
  project_id?: string;
  dataset_version_id?: string;
  epochs?: number;
  lora_rank?: number;
  compute_mode?: string;
  model_version_id?: string;
  type?: string;
  region?: string;
}
