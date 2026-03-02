import type { Model } from 'mongoose';
import { User } from './User';
import { Org } from './Org';
import { SessionModel } from './Session';
import { Project } from './Project';
import { Dataset } from './Dataset';
import { DatasetVersion } from './DatasetVersion';
import { Run } from './Run';
import { ModelVersion } from './ModelVersion';
import { Deployment } from './Deployment';
import { Evaluation } from './Evaluation';
import { OrgCredential } from './OrgCredential';
import { ApiKey } from './ApiKey';
import { Pipeline } from './Pipeline';
import { Trigger } from './Trigger';
import { KnowledgeBase } from './KnowledgeBase';
import { ProjectChat } from './ProjectChat';
import { ProjectDataset } from './ProjectDataset';
import { ScriptVersion } from './ScriptVersion';
import { Chat } from './Chat';
import { ChatMessage } from './ChatMessage';

export { User, Org, SessionModel, Project, Dataset, DatasetVersion, Run, ModelVersion, Deployment, Evaluation, OrgCredential, ApiKey, Pipeline, Trigger, KnowledgeBase, ProjectChat, ProjectDataset, ScriptVersion, Chat, ChatMessage };

export const models = [
  User,
  Org,
  SessionModel,
  Project,
  Dataset,
  DatasetVersion,
  Run,
  ModelVersion,
  Deployment,
  Evaluation,
  OrgCredential,
  ApiKey,
  Pipeline,
  Trigger,
  KnowledgeBase,
  ProjectChat,
  ProjectDataset,
  ScriptVersion,
  Chat,
  ChatMessage,
] as Model<unknown>[];
