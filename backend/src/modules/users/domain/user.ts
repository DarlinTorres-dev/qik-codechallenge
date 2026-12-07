/** Public shape of a user. It deliberately has no credential fields. */
export interface User {
  id: string;
  email: string;
  fullName: string;
  createdAt: Date;
}

export interface NewUser {
  email: string;
  fullName: string;
  passwordHash: string;
}

/** Only returned by the repository method that authentication needs; never leaves the auth flow. */
export interface UserWithCredentials extends User {
  passwordHash: string;
}
