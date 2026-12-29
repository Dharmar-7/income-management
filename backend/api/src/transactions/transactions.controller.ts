import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TransactionType, ImportSource } from '@prisma/client';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { BulkBankDto, BulkDeleteDto, CleanupFixDto, CleanupUndoDto } from './dto/cleanup.dto';
import { CleanupService } from './cleanup.service';

// Helper to safely parse integers from query params
function toInt(val: string | undefined, fallback: number): number {
  const n = parseInt(val ?? '', 10);
  return isNaN(n) ? fallback : n;
}

// A date query param, or undefined when missing/unparseable (never Invalid Date,
// which would make Prisma throw a 500).
function toDate(val: string | undefined): Date | undefined {
  if (!val) return undefined;
  const d = new Date(val);
  return isNaN(d.getTime()) ? undefined : d;
}

@Controller('transactions')
@UseGuards(ClerkAuthGuard)
export class TransactionsController {
  constructor(
    private service: TransactionsService,
    private cleanup: CleanupService,
  ) {}

  // GET /transactions?page=1&limit=20&search=swiggy&type=DEBIT&sortBy=date&sortOrder=desc
  @Get()
  findAll(
    @CurrentUser() userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('type') type?: string,
    @Query('source') source?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
    @Query('bankId') bankId?: string,
    @Query('totals') totals?: string,
  ) {
    // Get the internal userId from our DB using clerkId
    return this.service.findAll(userId, {
      page: Math.max(toInt(page, 1), 1),
      limit: Math.min(Math.max(toInt(limit, 20), 1), 100), // 1–100 per page
      search: search?.trim() || undefined,
      categoryId: categoryId || undefined,
      // Unknown types are ignored rather than crashing the query.
      type: (Object.values(TransactionType) as string[]).includes(type ?? '') ? (type as TransactionType) : undefined,
      bankId: bankId || undefined,
      withTotals: totals === '1' || totals === 'true',
      // Unknown values are ignored rather than matching nothing.
      source: (Object.values(ImportSource) as string[]).includes(source ?? '') ? (source as ImportSource) : undefined,
      dateFrom: toDate(dateFrom),
      dateTo: toDate(dateTo),
      sortBy: (sortBy === 'amount' ? 'amount' : 'date') as 'date' | 'amount',
      sortOrder: (sortOrder === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc',
    });
  }

  // GET /transactions/summary?month=4&year=2026
  @Get('summary')
  getSummary(
    @CurrentUser() userId: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    return this.service.getSummary(
      userId,
      month ? toInt(month, undefined!) : undefined,
      year ? toInt(year, undefined!) : undefined,
    );
  }

  // GET /transactions/by-category?month=4&year=2026
  @Get('by-category')
  getByCategory(
    @CurrentUser() userId: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
  ) {
    return this.service.getByCategory(
      userId,
      month ? toInt(month, undefined!) : undefined,
      year ? toInt(year, undefined!) : undefined,
    );
  }

  // GET /transactions/by-month
  @Get('by-month')
  getByMonth(@CurrentUser() userId: string) {
    return this.service.getByMonth(userId);
  }

  // GET /transactions/history?months=12 — compact rows for on-device analysis
  // (Velora Brain). Declared before ':id' so 'history' isn't read as an id.
  @Get('history')
  getHistory(@CurrentUser() userId: string, @Query('months') months?: string) {
    return this.service.getHistory(userId, toInt(months, 12));
  }

  // GET /transactions/categories — list all categories for dropdown
  @Get('categories')
  getCategories() {
    return this.service.getCategories();
  }

  // GET /transactions/cleanup — names grouped, with the ones that look wrong
  // flagged (Fix names & categories). Declared before ':id'.
  @Get('cleanup')
  cleanupGroups(@CurrentUser() userId: string) {
    return this.cleanup.groups(userId);
  }

  // POST /transactions/cleanup/fix — rename / re-categorise a whole name group
  @Post('cleanup/fix')
  cleanupFix(@CurrentUser() userId: string, @Body() body: CleanupFixDto) {
    return this.cleanup.fix(userId, body);
  }

  // POST /transactions/cleanup/undo — put back what a fix changed
  @Post('cleanup/undo')
  cleanupUndo(@CurrentUser() userId: string, @Body() body: CleanupUndoDto) {
    return this.cleanup.undo(userId, body);
  }

  // POST /transactions/bulk-delete — delete several transactions in one request
  // (multi-select). Declared before ':id'.
  @Post('bulk-delete')
  removeMany(@CurrentUser() userId: string, @Body() body: BulkDeleteDto) {
    return this.service.removeMany(userId, body.ids);
  }

  // POST /transactions/bulk-bank — set or clear the bank on several at once.
  @Post('bulk-bank')
  setBankMany(@CurrentUser() userId: string, @Body() body: BulkBankDto) {
    return this.service.setBankMany(userId, body.ids, body.bankId || null);
  }

  // GET /transactions/:id — single transaction detail
  @Get(':id')
  findOne(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.service.findOne(userId, id);
  }

  // PATCH /transactions/:id — update category or note
  @Patch(':id')
  update(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: UpdateTransactionDto,
  ) {
    return this.service.update(userId, id, body);
  }

  // POST /transactions — manually add a transaction
  @Post()
  create(
    @CurrentUser() userId: string,
    @Body() body: CreateTransactionDto,
  ) {
    return this.service.create(userId, body);
  }

  // DELETE /transactions/:id — only works for MANUAL transactions
  @Delete(':id')
  remove(@CurrentUser() userId: string, @Param('id') id: string) {
    return this.service.remove(userId, id);
  }
}
