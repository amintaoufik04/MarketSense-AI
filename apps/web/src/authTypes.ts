export type AuthUser = {
  id: string;
  fullName: string;
  email: string;
  role: 'TRADER' | 'ADMIN';
  createdAt: string;
};

export type AuthSession = {
  accessToken: string;
  user: AuthUser;
};
