import { Module } from '@nestjs/common';
import { UsernameService } from './username.service';

/**
 * Standalone so both AuthModule (auto-assign at registration) and UsersModule
 * (availability check, edit, search) can use it without a circular import —
 * UsersModule already imports AuthModule for the JWT guard.
 *
 * PrismaService comes from the @Global DatabaseModule, so there is nothing to
 * import here.
 */
@Module({
  providers: [UsernameService],
  exports: [UsernameService],
})
export class UsernameModule {}
