import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ArrayMaxSize,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';

// POST /transactions/cleanup/fix — rename and/or re-categorise every entry
// called `merchant` (or just the chosen `ids` among them).
export class CleanupFixDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  merchant: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  newName?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  // Also use this name/category for future SMS from the same UPI ID (or name).
  @IsOptional()
  @IsBoolean()
  remember?: boolean;

  // Only these entries of the group (used for shared labels like "UPI Payment").
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids?: string[];
}

export class UndoRowDto {
  @IsString()
  id: string;

  @IsString()
  @MaxLength(200)
  merchant: string;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  // What the fix set: the entry is put back only if it still looks like this.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  newMerchant?: string;

  @IsOptional()
  @IsString()
  newCategoryId?: string | null;
}

export class UndoPayeeDto {
  @IsString()
  @MaxLength(300)
  key: string;

  // null = there was no remembered name before, so the new one is removed.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  // What the fix saved: restored only if the memory still holds this.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  newName?: string;

  @IsOptional()
  @IsString()
  newCategoryId?: string | null;
}

// POST /transactions/cleanup/undo — put back what a fix changed.
export class CleanupUndoDto {
  @IsArray()
  @ArrayMaxSize(50000) // a fix has no size limit, so neither may its undo
  @ValidateNested({ each: true })
  @Type(() => UndoRowDto)
  rows: UndoRowDto[];

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => UndoPayeeDto)
  payees: UndoPayeeDto[];
}

// POST /transactions/bulk-delete — delete several of the user's transactions in
// one go (multi-select on Transactions). Capped so one request stays small.
export class BulkDeleteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  ids: string[];
}

// POST /transactions/bulk-bank — set (or clear, with null/'') the bank on
// several transactions at once (multi-select → Set bank).
export class BulkBankDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  ids: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  bankId?: string | null;
}
