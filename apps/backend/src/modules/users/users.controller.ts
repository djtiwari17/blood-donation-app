import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import {
  SearchUsersQueryDto,
  SetUsernameDto,
  UsernameAvailableQueryDto,
} from './dto/username.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { User } from '@prisma/client';

@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  getMe(@CurrentUser() user: User) {
    return this.usersService.getMe(user.id);
  }

  @Patch('me')
  updateMe(@CurrentUser() user: User, @Body() dto: UpdateUserDto) {
    return this.usersService.updateMe(user.id, dto);
  }

  // ── Username ───────────────────────────────────────────────────────────────

  /**
   * Debounced live check behind the onboarding/settings field. Bearer-only:
   * the register call already returns a token pair, so onboarding can reach it
   * without opening this up publicly.
   */
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Get('username-available')
  checkUsername(@Query() query: UsernameAvailableQueryDto) {
    return this.usersService.checkUsernameAvailable(query.u);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Patch('me/username')
  setUsername(@CurrentUser() user: User, @Body() dto: SetUsernameDto) {
    return this.usersService.setUsername(user.id, dto.username);
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  /**
   * Throttled harder than the rest: prefix search over a donor directory is an
   * enumeration surface, and the result count is capped in the service.
   */
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get('search')
  search(@Query() query: SearchUsersQueryDto) {
    return this.usersService.searchByUsername(query.username);
  }

  /**
   * Declared last so the static routes above ('me', 'search',
   * 'username-available') are matched before this wildcard segment.
   */
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Get('by-username/:username')
  getPublicProfile(@Param('username') username: string) {
    return this.usersService.getPublicProfile(username);
  }
}
