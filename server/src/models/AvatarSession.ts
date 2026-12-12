import { Schema, model, Document, Types } from 'mongoose';
import { AvatarProviderName } from '../services/avatar/avatar.types';

export type AvatarSessionStatus = 'active' | 'closed' | 'expired';

export interface IAvatarSession extends Document {
  _id: Types.ObjectId;
  providerSessionId: string;
  userId: Types.ObjectId;
  provider: AvatarProviderName;
  interviewSessionId?: Types.ObjectId;
  serverSessionToken?: string;
  status: AvatarSessionStatus;
  expiresAt: Date;
  closedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const avatarSessionSchema = new Schema<IAvatarSession>(
  {
    providerSessionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['heygen', 'liveavatar', 'tavus', 'simli', 'none'],
      required: true,
    },
    interviewSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'InterviewSession',
      required: false,
    },
    serverSessionToken: {
      type: String,
      select: false,
    },
    status: {
      type: String,
      enum: ['active', 'closed', 'expired'],
      default: 'active',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    closedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: any) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.serverSessionToken;
        return ret;
      },
    },
  }
);

// Automatically purge expired avatar session records 24h after expiry
avatarSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 });

export const AvatarSession = model<IAvatarSession>('AvatarSession', avatarSessionSchema);
