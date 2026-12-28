import { getOrCreateSessionSecret } from './auth.js';
import { errorJson, isForbiddenCrossSiteApiRequest, json, type WorkerEnv } from './http.js';
import { handleStudentRoutes } from './routes/student.js';
import { handleTeacherRoutes } from './routes/teacher.js';

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (isForbiddenCrossSiteApiRequest(request, pathname)) {
      return errorJson('Cross-site API requests are blocked', 403);
    }

    try {
      if (pathname === '/api/health' && request.method === 'GET') {
        return json({ ok: true });
      }

      if (pathname.startsWith('/api/student/')) {
        const secret = await getOrCreateSessionSecret(env);
        const subPath = pathname.slice('/api/student'.length);
        const res = await handleStudentRoutes(request, env, secret, subPath);
        return res ?? errorJson('ไม่พบเส้นทาง API นี้', 404);
      }

      if (pathname.startsWith('/api/teacher/')) {
        const secret = await getOrCreateSessionSecret(env);
        const subPath = pathname.slice('/api/teacher'.length);
        const res = await handleTeacherRoutes(request, env, secret, subPath);
        return res ?? errorJson('ไม่พบเส้นทาง API นี้', 404);
      }

      if (pathname.startsWith('/api/')) {
        return errorJson('ไม่พบเส้นทาง API นี้', 404);
      }

      return env.ASSETS.fetch(request);
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'unhandled_worker_error',
          method: request.method,
          path: pathname,
          message: error instanceof Error ? error.message : String(error),
        })
      );
      return errorJson('เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์', 500);
    }
  },
} satisfies ExportedHandler<WorkerEnv>;
