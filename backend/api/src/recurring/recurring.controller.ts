import {
  Controller, Get, Post, Put, Delete,
  Param, Body, UseGuards,
} from '@nestjs/common';
import { RecurringService } from './recurring.service';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateRecurringDto } from './dto/create-recurring.dto';
import { UpdateRecurringDto } from './dto/update-recurring.dto';
import { MarkPaidDto } from './dto/mark-paid.dto';

@Controller('recurring')
@UseGuards(ClerkAuthGuard)
export class RecurringController {
  constructor(private service: RecurringService) {}

  @Get()
  findAll(@CurrentUser() clerkId: string) {
    return this.service.findAll(clerkId);
  }

  @Post()
  create(@CurrentUser() clerkId: string, @Body() dto: CreateRecurringDto) {
    return this.service.create(clerkId, dto);
  }

  @Put(':id')
  update(
    @CurrentUser() clerkId: string,
    @Param('id') id: string,
    @Body() dto: UpdateRecurringDto,
  ) {
    return this.service.update(clerkId, id, dto);
  }

  // Candidate bank transactions to link this bill to (link picker).
  @Get(':id/matches')
  matches(@CurrentUser() clerkId: string, @Param('id') id: string) {
    return this.service.getMatches(clerkId, id);
  }

  // Pass { transactionId } to link an existing bank tx; omit to record a new one.
  // { amount } sets this payment's amount (for bills whose amount varies).
  @Post(':id/pay')
  markPaid(
    @CurrentUser() clerkId: string,
    @Param('id') id: string,
    @Body() body: MarkPaidDto,
  ) {
    return this.service.markPaid(clerkId, id, { transactionId: body.transactionId, amount: body.amount });
  }

  @Delete(':id')
  remove(@CurrentUser() clerkId: string, @Param('id') id: string) {
    return this.service.remove(clerkId, id);
  }
}
