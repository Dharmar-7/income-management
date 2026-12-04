/**
 * Tests for the web ATS Check page and the Job Finder settings switch.
 * Clerk is mocked; global fetch is mocked so the real apiUpload helper runs
 * and we can inspect the multipart request it sends.
 */
import '@testing-library/jest-dom';
import { ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AtsView, { type AtsResult } from '@/app/ats/AtsView';
import JobFinderSetting from '@/app/settings/JobFinderSetting';

jest.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: jest.fn().mockResolvedValue('tok') }),
}));

const JD = 'We need a React and TypeScript developer with Node, AWS and Docker experience to build web apps.';

const RESULT: AtsResult = {
  score: 82,
  coverage: 75,
  matched: ['react', 'typescript', 'node'],
  missing: ['aws', 'docker'],
  checks: [
    { key: 'contact', label: 'Contact email present', ok: true, hint: 'Add an email.' },
    { key: 'skills', label: 'Skills section', ok: false, hint: 'Add a "Skills" section listing your key tools and technologies.' },
  ],
  keywordCount: 5,
  resumeWordCount: 400,
  jobTitle: 'Frontend Developer',
};

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  localStorage.clear();
});

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, statusText: 'x', json: async () => body };
}

function pdf(name = 'resume.pdf', type = 'application/pdf') {
  return new File(['%PDF-1.4 resume'], name, { type });
}

function chooseFile(file: File) {
  fireEvent.change(screen.getByTestId('resume-input'), { target: { files: [file] } });
}

const reviewBtn = () => screen.getByRole('button', { name: /review my resume|review again/i });

describe('AtsView', () => {
  it('rejects a file that is not a PDF or image', () => {
    render(<AtsView />);
    chooseFile(new File(['hi'], 'resume.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Upload your resume as a PDF or an image.');
    expect(screen.getByText('Pick your resume')).toBeInTheDocument();
  });

  it('rejects a file over 10MB', () => {
    render(<AtsView />);
    const big = pdf();
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    chooseFile(big);
    expect(screen.getByRole('alert')).toHaveTextContent('Resume must be under 10MB.');
    expect(screen.getByText('Pick your resume')).toBeInTheDocument();
  });

  it('asks for a resume, then a fuller job description, before sending', () => {
    render(<AtsView />);
    fireEvent.click(reviewBtn());
    expect(screen.getByRole('alert')).toHaveTextContent('Pick your resume first.');

    chooseFile(pdf());
    expect(screen.getByText('resume.pdf')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'React dev' } });
    fireEvent.click(reviewBtn());
    expect(screen.getByRole('alert')).toHaveTextContent('Paste a fuller job description');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends multipart FormData with the token and shows the result', async () => {
    fetchMock.mockResolvedValue(jsonResponse(RESULT));
    render(<AtsView initialTitle="Frontend Developer" initialJd={JD} />);

    expect(screen.getByLabelText('Job description')).toHaveValue(JD);
    expect(screen.getByLabelText('Job title (optional)')).toHaveValue('Frontend Developer');

    chooseFile(pdf());
    fireEvent.click(reviewBtn());

    await waitFor(() => expect(screen.getByTestId('ats-score')).toHaveTextContent('82'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/ats\/review$/);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(Object.keys(headers).map(h => h.toLowerCase())).not.toContain('content-type');
    expect(init.body).toBeInstanceOf(FormData);
    const fd = init.body as FormData;
    expect((fd.get('file') as File).name).toBe('resume.pdf');
    expect(fd.get('jobDescription')).toBe(JD);
    expect(fd.get('jobTitle')).toBe('Frontend Developer');

    expect(screen.getByText('Strong match')).toBeInTheDocument();
    expect(screen.getByText(/75% of the job's key terms/)).toBeInTheDocument();
    expect(screen.getByText('typescript')).toBeInTheDocument();
    expect(screen.getByText('docker')).toBeInTheDocument();
    expect(screen.getByText(/Add a "Skills" section/)).toBeInTheDocument();
    // Passed checks don't show their hint.
    expect(screen.queryByText('Add an email.')).not.toBeInTheDocument();
    expect(reviewBtn()).toHaveTextContent('Review again');
  });

  it('leaves out jobTitle when it is blank and accepts images', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ...RESULT, score: 40, jobTitle: null }));
    render(<AtsView initialJd={JD} />);
    chooseFile(new File(['img'], 'scan.jpg', { type: 'image/jpeg' }));
    fireEvent.click(reviewBtn());
    await waitFor(() => expect(screen.getByText('Needs work')).toBeInTheDocument());
    const fd = (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as FormData;
    expect(fd.has('jobTitle')).toBe(false);
  });

  it('shows the server error message', async () => {
    fetchMock.mockResolvedValue(jsonResponse(
      { message: 'Could not read that resume file. Upload a text-based PDF (or a clear photo/scan).' }, 400,
    ));
    render(<AtsView initialJd={JD} />);
    chooseFile(pdf());
    fireEvent.click(reviewBtn());
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Could not read that resume file.'),
    );
    expect(screen.queryByTestId('ats-score')).not.toBeInTheDocument();
  });
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('JobFinderSetting', () => {
  it('is off by default and toggles the saved flag', async () => {
    wrap(<JobFinderSetting />);
    const sw = screen.getByRole('switch', { name: /job finder/i });
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));

    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
    expect(localStorage.getItem('velora-job-finder-enabled')).toBe('1');

    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
    expect(localStorage.getItem('velora-job-finder-enabled')).toBe('0');
  });

  it('reads an existing "on" setting', async () => {
    localStorage.setItem('velora-job-finder-enabled', '1');
    wrap(<JobFinderSetting />);
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /job finder/i })).toHaveAttribute('aria-checked', 'true'),
    );
  });
});
