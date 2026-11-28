import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiService } from '../services/apiService';
import type { BatchAudioJobStatus, NovelChapterDetail, NovelChapterSummary, NovelSummary } from '../types/murmur';
import {
  BookIcon,
  ChapterIcon,
  DownloadIcon,
  HeadphonesIcon,
  RefreshIcon,
  StopIcon,
  TrashIcon,
} from './Icons';

interface LightNovelReaderProps {
  onReadChapter: (chapterContent: string, chapterTitle: string, novelId: string, chapterIndex: number) => void;
  activeReadingNovelId?: string | null;
  activeReadingChapterIndex?: number | null;
  onAdvanceChapter?: (novelId: string, nextChapterIndex: number) => void;
}

export const LightNovelReader: React.FC<LightNovelReaderProps> = ({
  onReadChapter,
  activeReadingNovelId,
  activeReadingChapterIndex,
}) => {
  const [novels, setNovels] = useState<NovelSummary[]>([]);
  const [selectedNovel, setSelectedNovel] = useState<NovelSummary | null>(null);
  const [chapters, setChapters] = useState<NovelChapterSummary[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<NovelChapterDetail | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [chapterSearchQuery, setChapterSearchQuery] = useState('');
  const [isLoadingNovels, setIsLoadingNovels] = useState(false);
  const [isLoadingChapters, setIsLoadingChapters] = useState(false);
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<import('../types/murmur').NovelImportJobStatus | null>(null);
  const [uploadBytePercent, setUploadBytePercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Batch chapter audio generation state
  const [selectedChapterIndices, setSelectedChapterIndices] = useState<Set<number>>(new Set());
  const [rangeStart, setRangeStart] = useState<string>('1');
  const [rangeEnd, setRangeEnd] = useState<string>('10');
  const [activeAudioJob, setActiveAudioJob] = useState<BatchAudioJobStatus | null>(null);
  const [isStartingBatch, setIsStartingBatch] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const loadNovels = useCallback(async () => {
    setIsLoadingNovels(true);
    setError(null);
    try {
      const data = await apiService.listNovels();
      setNovels(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load novel library.');
    } finally {
      setIsLoadingNovels(false);
    }
  }, []);

  useEffect(() => {
    void loadNovels();
  }, [loadNovels]);

  // Cleanup polling timer on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, []);

  const refreshChaptersList = useCallback(async (novelId: string) => {
    try {
      const chs = await apiService.listNovelChapters(novelId);
      setChapters(chs);
    } catch {
      // Background refresh failure can be silently ignored
    }
  }, []);

  // Poll active audio job if running
  useEffect(() => {
    if (!activeAudioJob || activeAudioJob.status !== 'processing') {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    const pollJob = async () => {
      try {
        const latest = await apiService.getBatchAudioJobStatus(activeAudioJob.jobId);
        setActiveAudioJob(latest);

        if (latest.status === 'completed' || latest.status === 'failed' || latest.status === 'cancelled') {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          if (selectedNovel) {
            void refreshChaptersList(selectedNovel.id);
            // Also refresh currently open chapter if it was updated
            if (selectedChapter) {
              void apiService.getNovelChapter(selectedNovel.id, selectedChapter.chapterIndex).then((up) => {
                setSelectedChapter(up);
              });
            }
          }
        }
      } catch {
        // Continue polling next interval
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void pollJob();
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeAudioJob, selectedNovel, selectedChapter, refreshChaptersList]);

  const handleSelectNovel = async (novel: NovelSummary) => {
    setSelectedNovel(novel);
    setSelectedChapter(null);
    setChapterSearchQuery('');
    setSelectedChapterIndices(new Set());
    setIsLoadingChapters(true);
    setError(null);
    try {
      const chs = await apiService.listNovelChapters(novel.id);
      setChapters(chs);
      const targetIndex = novel.lastReadChapter > 0 ? novel.lastReadChapter : 1;
      const chDetail = await apiService.getNovelChapter(novel.id, targetIndex);
      setSelectedChapter(chDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chapters.');
    } finally {
      setIsLoadingChapters(false);
    }
  };

  const handleSelectChapter = async (chapterIndex: number) => {
    if (!selectedNovel) return;
    setIsLoadingContent(true);
    setError(null);
    try {
      const chDetail = await apiService.getNovelChapter(selectedNovel.id, chapterIndex);
      setSelectedChapter(chDetail);
      void apiService.updateNovelProgress(selectedNovel.id, chapterIndex);
      setSelectedNovel((prev) => (prev ? { ...prev, lastReadChapter: chapterIndex } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load chapter content.');
    } finally {
      setIsLoadingContent(false);
    }
  };

  const handleUploadEpub = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.epub')) {
      setError('Please select an EPUB (.epub) file.');
      return;
    }

    setIsUploading(true);
    setError(null);
    setUploadBytePercent(0);
    setUploadMessage('Uploading EPUB to cloud parser (0%)...');
    setUploadProgress(null);

    try {
      const res = await apiService.uploadNovelWithProgress(
        file,
        (status) => {
          setUploadProgress(status);
          setUploadBytePercent(null);
          if (status.stage === 'dissecting') {
            setUploadMessage(`Dissecting EPUB and parsing chapter index... (${status.progressPercent}%)`);
          } else if (status.stage === 'saving') {
            setUploadMessage(
              `Saving chapters to TiDB Cloud: ${status.processedChapters.toLocaleString()} of ${status.totalChapters.toLocaleString()} (${status.progressPercent}%)`
            );
          } else if (status.stage === 'completed') {
            setUploadMessage(`Complete! Imported ${status.totalChapters.toLocaleString()} chapters.`);
          }
        },
        (pct, loaded, total) => {
          setUploadBytePercent(pct);
          const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
          const totalMb = (total / (1024 * 1024)).toFixed(1);
          setUploadMessage(`Uploading EPUB: ${pct}% (${loadedMb} MB / ${totalMb} MB)...`);
        }
      );

      setUploadMessage(res.message);
      await loadNovels();
      if (res.id) {
        const updated = await apiService.getNovel(res.id);
        if (updated) {
          await handleSelectNovel(updated);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload and dissect EPUB.');
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
      setUploadBytePercent(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDeleteNovel = async (novelId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Delete this novel and all of its chapters from your library?')) return;

    try {
      await apiService.deleteNovel(novelId);
      if (selectedNovel?.id === novelId) {
        setSelectedNovel(null);
        setSelectedChapter(null);
        setChapters([]);
      }
      await loadNovels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete novel.');
    }
  };

  // Chapter Selection handlers
  const toggleChapterSelection = (chapterIndex: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedChapterIndices((prev) => {
      const next = new Set(prev);
      if (next.has(chapterIndex)) {
        next.delete(chapterIndex);
      } else {
        next.add(chapterIndex);
      }
      return next;
    });
  };

  const handleSelectRange = () => {
    const s = parseInt(rangeStart, 10);
    const e = parseInt(rangeEnd, 10);
    if (isNaN(s) || isNaN(e) || s < 1 || e < s) return;

    setSelectedChapterIndices((prev) => {
      const next = new Set(prev);
      for (let i = s; i <= e; i++) {
        next.add(i);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedChapterIndices(new Set(filteredChapters.map((c) => c.chapterIndex)));
  };

  const handleClearSelection = () => {
    setSelectedChapterIndices(new Set());
  };

  // Start background batch generation
  const handleStartBatchAudio = async () => {
    if (!selectedNovel || selectedChapterIndices.size === 0) return;
    setIsStartingBatch(true);
    setError(null);
    try {
      const indices = Array.from(selectedChapterIndices).sort((a, b) => a - b);
      const job = await apiService.startBatchChapterAudio(selectedNovel.id, indices);
      setActiveAudioJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start batch audio generation.');
    } finally {
      setIsStartingBatch(false);
    }
  };

  const handleCancelBatchAudio = async () => {
    if (!activeAudioJob) return;
    try {
      await apiService.cancelBatchAudioJob(activeAudioJob.jobId);
      setActiveAudioJob((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel audio generation.');
    }
  };

  const filteredNovels = useMemo(() => {
    if (!searchQuery.trim()) return novels;
    const q = searchQuery.toLowerCase();
    return novels.filter(
      (n) => n.title.toLowerCase().includes(q) || (n.author && n.author.toLowerCase().includes(q))
    );
  }, [novels, searchQuery]);

  const filteredChapters = useMemo(() => {
    if (!chapterSearchQuery.trim()) return chapters;
    const q = chapterSearchQuery.toLowerCase();
    return chapters.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        `chapter ${c.chapterIndex}`.includes(q) ||
        String(c.chapterIndex).includes(q)
    );
  }, [chapters, chapterSearchQuery]);

  return (
    <div className="card novel-reader-card">
      <div className="card-header">
        <div className="novel-header-title">
          <BookIcon size={20} className="novel-brand-icon" />
          <div>
            <h2>Light Novels & EPUB Chapter Reader</h2>
            <p className="text-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
              Upload massive EPUBs (e.g. 2,000+ chapters). Background audio generation, streaming & named MP3 downloads.
            </p>
          </div>
        </div>

        <div className="card-actions">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleUploadEpub}
            accept=".epub"
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
          >
            {isUploading ? 'Importing EPUB...' : '+ Upload EPUB Novel'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void loadNovels()}
            title="Refresh novel list"
          >
            <RefreshIcon size={14} />
          </button>
        </div>
      </div>

      {(isUploading || uploadMessage) && (
        <div className="generation-progress-box" style={{ margin: '10px 0 16px 0' }}>
          <div className="generation-progress-header">
            <span className="generation-status-title">
              <span className="spinner-dot" />
              {uploadMessage || 'Processing EPUB Novel...'}
            </span>
            <span className="generation-eta-badge">
              {uploadBytePercent !== null
                ? `${uploadBytePercent}% uploaded`
                : uploadProgress
                  ? `${uploadProgress.progressPercent}%`
                  : 'Starting...'}
            </span>
          </div>

          <div className="generation-track" style={{ height: '8px' }}>
            <div
              className="generation-fill"
              style={{
                width: `${Math.max(
                  4,
                  uploadBytePercent !== null
                    ? uploadBytePercent
                    : uploadProgress
                      ? uploadProgress.progressPercent
                      : 6
                )}%`,
              }}
            />
          </div>

          {uploadProgress && uploadProgress.totalChapters > 0 && (
            <div className="generation-details-row">
              <span className="generation-detail">
                {uploadProgress.stage === 'saving'
                  ? `Saved ${uploadProgress.processedChapters.toLocaleString()} of ${uploadProgress.totalChapters.toLocaleString()} chapters`
                  : `Dissecting chapters...`}
              </span>
              <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                {uploadProgress.title || ''}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Batch Audio Generation Live Progress Banner */}
      {activeAudioJob && activeAudioJob.status === 'processing' && (
        <div className="generation-progress-box" style={{ margin: '10px 0 16px 0', border: '1px solid #10b981' }}>
          <div className="generation-progress-header">
            <span className="generation-status-title" style={{ color: '#34d399' }}>
              <span className="spinner-dot" style={{ background: '#10b981' }} />
              Generating Chapter {activeAudioJob.currentChapterIndex || '...'}:{' '}
              {activeAudioJob.currentChapterTitle || 'Processing...'}
            </span>
            <span className="generation-eta-badge" style={{ background: '#10b981' }}>
              {activeAudioJob.completedChapters} / {activeAudioJob.totalChapters} ({activeAudioJob.progressPercent}%)
            </span>
          </div>

          <div className="generation-track" style={{ height: '8px' }}>
            <div
              className="generation-fill"
              style={{
                width: `${Math.max(4, activeAudioJob.progressPercent)}%`,
                background: 'linear-gradient(90deg, #10b981, #6366f1)',
              }}
            />
          </div>

          <div className="generation-details-row" style={{ marginTop: '8px' }}>
            <span className="generation-detail">
              {activeAudioJob.completedChapters} generated &bull; {activeAudioJob.failedCount} failed
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleCancelBatchAudio()}
              style={{ color: '#f87171', padding: '2px 8px', fontSize: '0.75rem' }}
            >
              <StopIcon size={12} /> Cancel Job
            </button>
          </div>
        </div>
      )}

      {activeAudioJob && activeAudioJob.status === 'completed' && (
        <div className="banner success-banner" style={{ margin: '10px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>
            Batch audio generation complete! {activeAudioJob.completedChapters} chapter audio files saved to Cloudinary.
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveAudioJob(null)}>
            Dismiss
          </button>
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}

      {!selectedNovel ? (
        // Shelf view of all novels
        <div className="novel-grid-section">
          <div className="novel-search-bar">
            <input
              type="text"
              className="library-input"
              placeholder="Search uploaded novels or authors..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {isLoadingNovels ? (
            <p className="text-muted" style={{ padding: '16px', textAlign: 'center' }}>
              Loading your light novel library...
            </p>
          ) : filteredNovels.length === 0 ? (
            <div className="novel-empty-state">
              <BookIcon size={36} />
              <p>No light novels uploaded yet.</p>
              <span className="text-muted">
                Upload your EPUB files (like <em>Shadow's Sleep</em>) to have all chapters extracted and organized automatically.
              </span>
            </div>
          ) : (
            <div className="novel-shelf-grid">
              {filteredNovels.map((novel) => {
                const accentColor = novel.coverColor || '#6366f1';
                return (
                  <div
                    key={novel.id}
                    className="novel-card"
                    onClick={() => void handleSelectNovel(novel)}
                    style={{ borderTop: `4px solid ${accentColor}` }}
                  >
                    <div className="novel-card-content">
                      <strong className="novel-card-title" title={novel.title}>
                        {novel.title}
                      </strong>
                      {novel.author && (
                        <span className="novel-card-author text-muted">by {novel.author}</span>
                      )}
                      <div className="novel-card-badges">
                        <span className="badge">
                          <ChapterIcon size={12} /> {novel.totalChapters.toLocaleString()} chs
                        </span>
                        {novel.lastReadChapter > 0 && (
                          <span className="badge badge-accent">
                            Ch. {novel.lastReadChapter}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="novel-card-footer">
                      <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                        {(novel.totalCharacters / 1000).toFixed(0)}k chars
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => void handleDeleteNovel(novel.id, e)}
                        title="Delete novel"
                      >
                        <TrashIcon size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        // Split view: Chapter Browser & Reader
        <div className="novel-view-container">
          <div className="novel-view-toolbar">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSelectedNovel(null);
                setSelectedChapter(null);
              }}
            >
              &larr; Back to Shelf
            </button>
            <div className="novel-view-meta">
              <strong>{selectedNovel.title}</strong>
              <span className="text-muted">
                ({selectedNovel.totalChapters.toLocaleString()} chapters total)
              </span>
            </div>
          </div>

          <div className="novel-view-body">
            {/* Left Column: Chapter List & Multi-Select Toolbar */}
            <div className="novel-chapter-sidebar">
              {/* Batch Action Toolbar */}
              <div className="novel-batch-toolbar">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 600 }}>Batch Audio Generator</span>
                  <span className="text-muted">
                    {selectedChapterIndices.size} selected
                  </span>
                </div>

                <div className="novel-batch-range-row">
                  <span className="text-muted" style={{ fontSize: '0.75rem' }}>Ch:</span>
                  <input
                    type="number"
                    min={1}
                    max={selectedNovel.totalChapters}
                    className="novel-batch-range-input"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    placeholder="From"
                  />
                  <span className="text-muted" style={{ fontSize: '0.75rem' }}>to</span>
                  <input
                    type="number"
                    min={1}
                    max={selectedNovel.totalChapters}
                    className="novel-batch-range-input"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    placeholder="To"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                    onClick={handleSelectRange}
                  >
                    Select
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '2px 6px', fontSize: '0.72rem' }}
                    onClick={handleSelectAllFiltered}
                  >
                    All ({filteredChapters.length})
                  </button>
                  {selectedChapterIndices.size > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', fontSize: '0.72rem' }}
                      onClick={handleClearSelection}
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1, padding: '3px 8px', fontSize: '0.75rem' }}
                    disabled={selectedChapterIndices.size === 0 || isStartingBatch || activeAudioJob?.status === 'processing'}
                    onClick={() => void handleStartBatchAudio()}
                    title="Generate audio in background for all selected chapters and store on Cloudinary"
                  >
                    <HeadphonesIcon size={12} />
                    {isStartingBatch ? 'Starting...' : `Generate (${selectedChapterIndices.size})`}
                  </button>
                </div>
              </div>

              <div className="novel-chapter-search">
                <input
                  type="text"
                  className="library-input"
                  placeholder="Filter chapters (e.g. 50 or title)..."
                  value={chapterSearchQuery}
                  onChange={(e) => setChapterSearchQuery(e.target.value)}
                  style={{ width: '100%', fontSize: '0.8rem' }}
                />
              </div>

              {isLoadingChapters ? (
                <p className="text-muted" style={{ padding: '12px' }}>Loading chapter index...</p>
              ) : (
                <div className="novel-chapter-scroll">
                  {filteredChapters.map((ch) => {
                    const isSelected = selectedChapter?.chapterIndex === ch.chapterIndex;
                    const isChecked = selectedChapterIndices.has(ch.chapterIndex);
                    const isReadingThis =
                      activeReadingNovelId === selectedNovel.id &&
                      activeReadingChapterIndex === ch.chapterIndex;
                    const hasAudio = !!ch.audioUrl;

                    return (
                      <div
                        key={ch.chapterIndex}
                        className={`novel-chapter-item ${isSelected ? 'active' : ''} ${isReadingThis ? 'reading' : ''}`}
                        onClick={() => void handleSelectChapter(ch.chapterIndex)}
                      >
                        <input
                          type="checkbox"
                          className="novel-chapter-checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          onClick={(e) => toggleChapterSelection(ch.chapterIndex, e)}
                          title="Select for batch audio generation"
                        />
                        <span className="novel-chapter-num">#{ch.chapterIndex}</span>
                        <span className="novel-chapter-title" title={ch.title}>
                          {ch.title}
                        </span>

                        {hasAudio && (
                          <a
                            href={apiService.getChapterDownloadUrl(selectedNovel.id, ch.chapterIndex)}
                            download
                            className="novel-audio-pill"
                            onClick={(e) => e.stopPropagation()}
                            title="Download pre-generated chapter MP3"
                          >
                            <DownloadIcon size={11} /> MP3
                          </a>
                        )}

                        {isReadingThis && (
                          <span className="reading-indicator" title="Currently reading aloud">
                            <HeadphonesIcon size={12} />
                          </span>
                        )}
                        <span className="novel-chapter-len text-muted">
                          {(ch.characterCount / 1000).toFixed(1)}k
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Column: Chapter Text, Stream Audio Player & Actions */}
            <div className="novel-reader-pane">
              {isLoadingContent ? (
                <p className="text-muted" style={{ padding: '24px', textAlign: 'center' }}>
                  Loading chapter text...
                </p>
              ) : selectedChapter ? (
                <>
                  <div className="novel-reader-header">
                    <div>
                      <h3 style={{ margin: '0 0 4px 0' }}>{selectedChapter.title}</h3>
                      <span className="text-muted" style={{ fontSize: '0.8rem' }}>
                        Chapter {selectedChapter.chapterIndex} of {selectedChapter.totalChapters} &bull;{' '}
                        {selectedChapter.characterCount.toLocaleString()} characters
                      </span>
                    </div>

                    <div className="novel-reader-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() =>
                          onReadChapter(
                            selectedChapter.content,
                            `${selectedNovel.title} - ${selectedChapter.title}`,
                            selectedNovel.id,
                            selectedChapter.chapterIndex
                          )
                        }
                      >
                        <HeadphonesIcon size={16} />
                        Read Aloud With Murmur
                      </button>

                      {/* Chapter Navigation Buttons */}
                      <div className="button-row">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={selectedChapter.chapterIndex <= 1}
                          onClick={() => void handleSelectChapter(selectedChapter.chapterIndex - 1)}
                        >
                          &larr; Prev
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={selectedChapter.chapterIndex >= selectedChapter.totalChapters}
                          onClick={() => void handleSelectChapter(selectedChapter.chapterIndex + 1)}
                        >
                          Next &rarr;
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Pre-Generated Audio Streaming & Download Player */}
                  {selectedChapter.audioUrl && (
                    <div className="novel-audio-player-banner">
                      <div className="novel-audio-player-top">
                        <div className="novel-audio-player-title">
                          <HeadphonesIcon size={16} />
                          Pre-Generated Audio (Cloudinary Stream)
                        </div>
                        <a
                          href={apiService.getChapterDownloadUrl(selectedNovel.id, selectedChapter.chapterIndex)}
                          download
                          className="btn btn-secondary btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          <DownloadIcon size={13} />
                          Download MP3 (Chapter {selectedChapter.chapterIndex} - {selectedChapter.title.slice(0, 20)}...)
                        </a>
                      </div>
                      <audio
                        controls
                        src={selectedChapter.audioUrl}
                        className="novel-audio-player-audio"
                      />
                    </div>
                  )}

                  <div className="novel-chapter-text-box">
                    <pre className="novel-text-content">{selectedChapter.content}</pre>
                  </div>
                </>
              ) : (
                <p className="text-muted" style={{ padding: '24px', textAlign: 'center' }}>
                  Select a chapter on the left to read or generate audio.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
