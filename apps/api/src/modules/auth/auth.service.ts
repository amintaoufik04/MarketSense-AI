import {
  ConflictException,
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, compare } from 'bcryptjs';
import { Pool } from 'pg';

type UserRow = {
  id: string;
  fullName: string;
  email: string;
  passwordHash?: string;
  role: 'TRADER' | 'ADMIN';
  createdAt: Date;
  isActive: boolean;
};

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private static readonly ADMIN_FULL_NAME = 'ADMIN';
  private static readonly ADMIN_EMAIL = 'admin@gmail.com';
  private static readonly ADMIN_PASSWORD = 'Admin123';

  private readonly db = new Pool({ connectionString: process.env.DATABASE_URL });

  constructor(private readonly jwt: JwtService) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name VARCHAR(120) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'TRADER' CHECK (role IN ('TRADER', 'ADMIN')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await this.seedAdmin();
  }

  private async seedAdmin() {
    const existing = await this.db.query(`SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1`);
    if (existing.rowCount) return;

    const passwordHash = await hash(AuthService.ADMIN_PASSWORD, 12);
    await this.db.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'ADMIN', TRUE)
       ON CONFLICT (email) DO UPDATE
         SET full_name = EXCLUDED.full_name,
             password_hash = EXCLUDED.password_hash,
             role = 'ADMIN',
             is_active = TRUE,
             updated_at = NOW()`,
      [AuthService.ADMIN_FULL_NAME, AuthService.ADMIN_EMAIL, passwordHash],
    );
  }

  async onModuleDestroy() {
    await this.db.end();
  }

  async register(input: { fullName: string; email: string; password: string }) {
    const fullName = String(input.fullName ?? '').trim();
    const email = this.normalizeEmail(input.email);
    const password = String(input.password ?? '');
    this.validateRegistration(fullName, email, password);

    const passwordHash = await hash(password, 12);
    try {
      const result = await this.db.query<UserRow>(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, full_name AS "fullName", email, role,
                   created_at AS "createdAt", is_active AS "isActive"`,
        [fullName, email, passwordHash],
      );
      return this.createSession(result.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Cette adresse email est déjà utilisée.');
      }
      throw error;
    }
  }

  async login(input: { email: string; password: string }) {
    const email = this.normalizeEmail(input.email);
    const password = String(input.password ?? '');
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, password_hash AS "passwordHash",
              role, created_at AS "createdAt", is_active AS "isActive"
       FROM users WHERE email = $1`,
      [email],
    );
    const user = result.rows[0];
    if (!user || !user.isActive || !(await compare(password, user.passwordHash!))) {
      throw new UnauthorizedException('Email ou mot de passe incorrect.');
    }
    return this.createSession(user);
  }

  async getCurrentUser(id: string) {
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, role,
              created_at AS "createdAt", is_active AS "isActive"
       FROM users WHERE id = $1 AND is_active = TRUE`,
      [id],
    );
    if (!result.rows[0]) throw new UnauthorizedException('Cette session n’est plus valide.');
    return { user: this.publicUser(result.rows[0]) };
  }

  async listTraders() {
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, role,
              created_at AS "createdAt", is_active AS "isActive"
       FROM users
       WHERE role = 'TRADER'
       ORDER BY created_at DESC`,
    );
    return { users: result.rows.map((user) => this.publicUser(user)) };
  }

  async deleteTrader(id: string) {
    const result = await this.db.query<{ id: string }>(
      `DELETE FROM users WHERE id = $1 AND role = 'TRADER' RETURNING id`,
      [id],
    );
    if (!result.rowCount) {
      throw new NotFoundException('Ce compte trader est introuvable.');
    }
    return { ok: true, id };
  }

  async updateProfile(
    id: string,
    input: { email?: string; currentPassword?: string; newPassword?: string },
  ) {
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, password_hash AS "passwordHash",
              role, created_at AS "createdAt", is_active AS "isActive"
       FROM users WHERE id = $1 AND is_active = TRUE`,
      [id],
    );
    const user = result.rows[0];
    if (!user) throw new UnauthorizedException('Cette session n’est plus valide.');

    const updates: string[] = [];
    const values: unknown[] = [];
    let index = 1;

    if (input.email !== undefined) {
      const email = this.normalizeEmail(input.email);
      if (email !== user.email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new BadRequestException('Veuillez saisir une adresse email valide.');
        }
        updates.push(`email = $${index++}`);
        values.push(email);
      }
    }

    if (input.newPassword) {
      const newPassword = String(input.newPassword);
      if (newPassword.length < 8 || newPassword.length > 72) {
        throw new BadRequestException('Le mot de passe doit contenir entre 8 et 72 caractères.');
      }
      if (!input.currentPassword) {
        throw new BadRequestException('Le mot de passe actuel est requis pour changer de mot de passe.');
      }
      if (!(await compare(String(input.currentPassword), user.passwordHash!))) {
        throw new BadRequestException('Le mot de passe actuel est incorrect.');
      }
      updates.push(`password_hash = $${index++}`);
      values.push(await hash(newPassword, 12));
    }

    if (updates.length === 0) {
      return { user: this.publicUser(user) };
    }

    values.push(id);
    try {
      const updated = await this.db.query<UserRow>(
        `UPDATE users SET ${updates.join(', ')}, updated_at = NOW()
         WHERE id = $${index}
         RETURNING id, full_name AS "fullName", email, role,
                   created_at AS "createdAt", is_active AS "isActive"`,
        values,
      );
      return { user: this.publicUser(updated.rows[0]) };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Cette adresse email est déjà utilisée.');
      }
      throw error;
    }
  }

  private async createSession(user: UserRow) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    });
    return { accessToken, user: this.publicUser(user) };
  }

  private publicUser(user: UserRow) {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
      isActive: user.isActive,
    };
  }

  private normalizeEmail(value: string) {
    return String(value ?? '').trim().toLowerCase();
  }

  private validateRegistration(fullName: string, email: string, password: string) {
    if (fullName.length < 2 || fullName.length > 120) {
      throw new BadRequestException('Le nom doit contenir entre 2 et 120 caractères.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Veuillez saisir une adresse email valide.');
    }
    if (password.length < 8 || password.length > 72) {
      throw new BadRequestException('Le mot de passe doit contenir entre 8 et 72 caractères.');
    }
  }
}
