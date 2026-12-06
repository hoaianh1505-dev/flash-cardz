import mongoose, { Schema, Document, Model } from 'mongoose';
import { IMeaning } from './Flashcard';

export interface ISharedWord extends Document {
  word: string;
  wordLower: string;
  meanings: IMeaning[];
  addedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SharedMeaningSchema = new Schema<IMeaning>(
  {
    text: { type: String, required: true, trim: true },
    type: { type: String, default: '' },
    phonetic: { type: String, default: '' },
  },
  { _id: false }
);

const SharedWordSchema = new Schema<ISharedWord>(
  {
    word: { type: String, required: true, trim: true },
    wordLower: { type: String, required: true, lowercase: true, unique: true, index: true },
    meanings: { type: [SharedMeaningSchema], required: true },
    addedBy: { type: String, default: '' },
  },
  { timestamps: true }
);

export const SharedWord: Model<ISharedWord> =
  (mongoose.models.SharedWord as Model<ISharedWord>) ||
  mongoose.model<ISharedWord>('SharedWord', SharedWordSchema);
