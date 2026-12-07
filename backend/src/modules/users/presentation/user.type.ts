import { Field, ID, ObjectType } from '@nestjs/graphql';
import { ApiProperty } from '@nestjs/swagger';
import type { User } from '../domain/user';

/** Public representation of a user for both GraphQL and REST. No credential fields exist here. */
@ObjectType('User')
export class UserDto implements User {
  @Field(() => ID)
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @Field()
  @ApiProperty({ example: 'ana@example.com' })
  email!: string;

  @Field()
  @ApiProperty({ example: 'Ana Pérez' })
  fullName!: string;

  @Field()
  @ApiProperty()
  createdAt!: Date;
}
