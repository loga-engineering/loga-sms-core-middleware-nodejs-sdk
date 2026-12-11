import {LogaSmsError} from './LogaSmsError';
import type {ApiProblem, FieldError} from '../models/v2';

export class LogaSmsApiError extends LogaSmsError {
    public readonly problem: ApiProblem;
    public readonly code: string;
    public readonly title?: string;
    public readonly detail?: string;
    public readonly traceId?: string;
    public readonly errors: FieldError[];
    public readonly retryAfter?: number;

    constructor(problem: ApiProblem, statusCode: number, body: string, retryAfter?: number) {
        super(`HTTP ${statusCode} ${problem.code}${problem.detail || problem.title ? `: ${problem.detail || problem.title}` : ''}`,
            statusCode, body);
        this.name = 'LogaSmsApiError';
        this.problem = problem;
        this.code = problem.code;
        this.title = problem.title;
        this.detail = problem.detail;
        this.traceId = problem.traceId;
        this.errors = problem.errors ?? [];
        this.retryAfter = retryAfter;
    }

    get retryable(): boolean {
        const status = this.statusCode ?? 0;
        return status === 429 || status >= 500 || this.code === 'REQUEST_IN_PROGRESS';
    }
}
