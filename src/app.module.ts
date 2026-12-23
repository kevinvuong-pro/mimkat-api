import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AppService } from '@/app.service';
import { AuthModule } from '@/auth/auth.module';
import { ChatModule } from '@/chat/chat.module';
import { RbacModule } from '@/rbac/rbac.module';
import { TreeModule } from '@/tree/tree.module';
import { AppController } from '@/app.controller';
import { AuditModule } from '@/audit/audit.module';
import { RedisModule } from '@/redis/redis.module';
import { TasksModule } from '@/tasks/tasks.module';
import { UsersModule } from '@/users/users.module';
import { validateEnv } from '@/config/env.validation';
import { PrismaModule } from '@/prisma/prisma.module';
import { HttpExceptionFilter } from '@/common/filters';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { ContentModule } from '@/content/content.module';
import { KinshipModule } from '@/kinship/kinship.module';
import { PersonsModule } from '@/persons/persons.module';
import { StorageModule } from '@/storage/storage.module';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { ApprovalsModule } from '@/approvals/approvals.module';
import { GenealogiesModule } from '@/genealogies/genealogies.module';
import { ScopedAuthzModule } from '@/scoped-authz/scoped-authz.module';
import { VerificationModule } from '@/verification/verification.module';
import { NotificationsModule } from '@/notifications/notifications.module';
import { RelationshipsModule } from '@/relationships/relationships.module';
import { ImageProcessingModule } from '@/image-processing/image-processing.module';

@Module({
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RbacGuard,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    ScheduleModule.forRoot(),
    RedisModule,
    AuthModule,
    ChatModule,
    RbacModule,
    TasksModule,
    UsersModule,
    PrismaModule,
    StorageModule,
    VerificationModule,
    NotificationsModule,
    ImageProcessingModule,
    AuditModule,
    ScopedAuthzModule,
    ApprovalsModule,
    PersonsModule,
    GenealogiesModule,
    RelationshipsModule,
    TreeModule,
    KinshipModule,
    ContentModule,
    ThrottlerModule.forRoot([
      {
        limit: 100, // 100 requests per ttl
        ttl: 60000, // 60 seconds
      },
    ]),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: { url: configService.get<string>('REDIS_URL') },
      }),
    }),
  ],
})
export class AppModule {}
