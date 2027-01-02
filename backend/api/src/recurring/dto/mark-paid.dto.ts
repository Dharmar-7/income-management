import { IsOptional, IsString, IsNumber, Min } from 'class-validator';

// Body for POST /recurring/:id/pay — optionally link an existing bank transaction,
// or give this time's amount (bills whose amount varies).
export class MarkPaidDto {
  @IsOptional()
  @IsString()
  transactionId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  amount?: number;
}
