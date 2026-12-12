import { Schema, model, Document, Types } from 'mongoose';

export interface IAptitudeReservation extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  questionId: Types.ObjectId;
  sessionId: Types.ObjectId;
  domain: string;
  reservedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const aptitudeReservationSchema = new Schema<IAptitudeReservation>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    questionId: {
      type: Schema.Types.ObjectId,
      ref: 'AptitudeQuestion',
      required: true,
      index: true,
    },
    sessionId: {
      type: Schema.Types.ObjectId,
      ref: 'AptitudeSession',
      required: true,
    },
    domain: {
      type: String,
      required: true,
      index: true,
    },
    reservedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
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

// Compound unique index guarantees a question cannot be concurrently allocated to multiple active sessions for the same user
aptitudeReservationSchema.index({ userId: 1, questionId: 1 }, { unique: true });
// TTL index automatically cleans up expired reservations if an ungraceful shutdown or crash occurred
aptitudeReservationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
aptitudeReservationSchema.index({ sessionId: 1 });
aptitudeReservationSchema.index({ userId: 1, domain: 1 });

export const AptitudeReservation = model<IAptitudeReservation>(
  'AptitudeReservation',
  aptitudeReservationSchema
);
