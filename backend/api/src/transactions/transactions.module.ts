import { Module } from '@nestjs/common';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';
import { AuthModule } from '../auth/auth.module';
import { ImportModule } from '../import/import.module';
import { CleanupService } from './cleanup.service';

@Module({
  imports: [AuthModule, ImportModule],
  controllers: [TransactionsController],
  providers: [TransactionsService, CleanupService],
})
export class TransactionsModule {}
