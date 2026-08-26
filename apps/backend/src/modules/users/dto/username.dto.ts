import { IsString, IsNotEmpty, Length } from 'class-validator';
import { Transform } from 'class-transformer';

/**
 * Length/charset are re-checked in the service via validateUsername() — the
 * shared rule that the mobile client uses too. These decorators only stop
 * absurd payloads before they reach it, so the service stays the single place
 * that decides what a valid username is.
 */

export class SetUsernameDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 40)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  username: string;
}

export class UsernameAvailableQueryDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 40)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  u: string;
}

export class SearchUsersQueryDto {
  @IsString()
  @IsNotEmpty()
  @Length(1, 40)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  username: string;
}
