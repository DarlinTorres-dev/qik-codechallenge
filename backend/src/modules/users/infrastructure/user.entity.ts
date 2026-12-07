import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('users')
@Unique('UQ_users_email', ['email'])
// Makes the UNIQUE above effectively case-insensitive even if a caller skips normalization.
@Check('CK_users_email_lowercase', '"email" = lower("email")')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Stored lowercase; uniqueness is enforced by the database, not by application code. */
  @Column({ type: 'varchar', length: 254 })
  email!: string;

  /**
   * `select: false` is a safety net: the hash is never loaded unless a query asks for it
   * explicitly, so it cannot leak by accident through a generic find().
   */
  @Column({ name: 'password_hash', type: 'varchar', length: 100, select: false })
  passwordHash!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
