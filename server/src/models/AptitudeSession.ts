import { Schema, model, Document, Types } from 'mongoose';
import { AptitudeDomain, AptitudeDifficulty } from './AptitudeQuestion';

export interface IAptitudeSessionResponse {
  questionId: Types.ObjectId;
  canonicalId: string;
  selectedOption: number;
  isCorrect: boolean;
  timeSpentSeconds: number;
  submittedAt: Date;
}

export interface IAptitudeSession extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  domain: AptitudeDomain;
  difficulty: AptitudeDifficulty | 'All';
  questionCount: number;
  questionIds: Types.ObjectId[];
  status: 'in_progress' | 'completed' | 'abandoned';
  currentQuestionIndex: number;
  responses: IAptitudeSessionResponse[];
  score: number;
  accuracy: number;
  isReviewMode: boolean;
  startedAt: Date;
  completedAt?: Date;
  timezone: string;
  practiceDate: string; // YYYY-MM-DD
  createdAt: Date;
  updatedAt: Date;
}

const aptitudeSessionResponseSchema = new Schema<IAptitudeSessionResponse>(
  {
    questionId: {
      type: Schema.Types.ObjectId,
      ref: 'AptitudeQuestion',
      required: true,
    },
    canonicalId: {
      type: String,
      required: true,
      trim: true,
    },
    selectedOption: {
      type: Number,
      required: true,
    },
    isCorrect: {
      type: Boolean,
      required: true,
    },
    timeSpentSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const aptitudeSessionSchema = new Schema<IAptitudeSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    domain: {
      type: String,
      required: true,
      enum: [
        'Quantitative Aptitude',
        'Logical Reasoning',
        'Verbal Ability',
        'Data Interpretation',
        'Programming Fundamentals',
        'Technical MCQs',
      ],
      index: true,
    },
    difficulty: {
      type: String,
      required: true,
      default: 'All',
    },
    questionCount: {
      type: Number,
      required: true,
      default: 5,
      min: 1,
      max: 30,
    },
    questionIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'AptitudeQuestion',
      },
    ],
    status: {
      type: String,
      enum: ['in_progress', 'completed', 'abandoned'],
      default: 'in_progress',
      index: true,
    },
    currentQuestionIndex: {
      type: Number,
      default: 0,
      min: 0,
    },
    responses: [aptitudeSessionResponseSchema],
    score: {
      type: Number,
      default: 0,
      min: 0,
    },
    accuracy: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    isReviewMode: {
      type: Boolean,
      default: false,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    completedAt: {
      type: Date,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    practiceDate: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: any) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

aptitudeSessionSchema.index({ userId: 1, domain: 1, status: 1 });
aptitudeSessionSchema.index({ userId: 1, practiceDate: 1 });
aptitudeSessionSchema.index({ userId: 1, createdAt: -1 });

export const AptitudeSession = model<IAptitudeSession>(
  'AptitudeSession',
  aptitudeSessionSchema
);
