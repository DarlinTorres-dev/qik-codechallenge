import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { MaxByteLength } from '../../../common/validation/max-byte-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { UserDto } from '../../users/presentation/user.type';
import type { AuthSession } from '../domain/ports';

/** bcrypt only reads the first 72 BYTES of a password; anything longer would be ignored. */
const BCRYPT_MAX_PASSWORD_BYTES = 72;

export class RegisterDto {
  @ApiProperty({ example: 'ana@example.com' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    minLength: 8,
    example: 'correct-horse-battery',
    description: `8 characters minimum, ${BCRYPT_MAX_PASSWORD_BYTES} bytes (UTF-8) maximum`,
  })
  @IsString()
  @MinLength(8)
  @MaxByteLength(BCRYPT_MAX_PASSWORD_BYTES)
  password!: string;

  @ApiProperty({ example: 'Ana Pérez', description: 'Trimmed; must not be blank' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  fullName!: string;
}

export class LoginDto {
  @ApiProperty({ example: 'ana@example.com' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // No minimum on login: it must not reveal the password rules to an attacker.
  @ApiProperty({ example: 'correct-horse-battery' })
  @IsString()
  @IsNotEmpty()
  @MaxByteLength(BCRYPT_MAX_PASSWORD_BYTES)
  password!: string;
}

export class AuthResponseDto implements AuthSession {
  @ApiProperty({ description: 'JWT (HS256). Send as `Authorization: Bearer <token>`.' })
  accessToken!: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType = 'Bearer' as const;

  @ApiProperty({ description: 'Token lifetime in seconds', example: 3600 })
  expiresIn!: number;

  @ApiProperty({ type: UserDto })
  user!: UserDto;

  static from(session: AuthSession): AuthResponseDto {
    return Object.assign(new AuthResponseDto(), session);
  }
}
