import { useCallback, useEffect, useRef, useState } from 'react';
import { apiService } from '../services/apiService';
import type { DocumentUploadResponse, SavedDocumentSummary } from '../types/murmur';
import { BookIcon, FolderIcon, RefreshIcon, SaveIcon, TrashIcon } from './Icons';

interface DocumentManagerProps {
  currentText: string;
  suggestedTitle?: string;
  onLoadText: (content: string, title?: string) => void;
}

const DEFAULT_FOLDERS = ['General', 'Books', 'Study', 'Work'];

export function DocumentManager({
  currentText,
  suggestedTitle,
  onLoadText,
}: DocumentManagerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Uploader state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentUploadResponse | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

  // Uploaded doc save state
  const [docSaveTitle, setDocSaveTitle] = useState('');
  const [docSaveFolder, setDocSaveFolder] = useState('Books');
  const [isSavingUploadedDoc, setIsSavingUploadedDoc] = useState(false);

  // Saved library state
  const [documents, setDocuments] = useState<SavedDocumentSummary[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('All');
  const [editorSaveTitle, setEditorSaveTitle] = useState('');
  const [editorSaveFolder, setEditorSaveFolder] = useState('General');
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [isSavingEditorText, setIsSavingEditorText] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const refreshLibrary = useCallback(async (folderFilter?: string) => {
    setLoadingLibrary(true);
    setLibraryError(null);
    try {
      const targetFolder = folderFilter ?? activeFolder;
      const [docs, folderList] = await Promise.all([
        apiService.listSavedDocuments(targetFolder === 'All' ? undefined : targetFolder),
        apiService.listFolders(),
      ]);
      setDocuments(docs);
      setFolders(folderList);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Could not load saved documents.');
    } finally {
      setLoadingLibrary(false);
    }
  }, [activeFolder]);

  useEffect(() => {
    void refreshLibrary('All');
  }, [refreshLibrary]);

  useEffect(() => {
    if (suggestedTitle && !editorSaveTitle) {
      setEditorSaveTitle(suggestedTitle);
    }
  }, [suggestedTitle, editorSaveTitle]);

  // When a document is parsed, default its save title to doc.title
  useEffect(() => {
    if (doc) {
      setDocSaveTitle(doc.title);
      setDocSaveFolder(doc.fileType === 'epub' ? 'Books' : 'General');
    }
  }, [doc]);

  const handleFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.epub') && !lower.endsWith('.docx')) {
      setUploadError('Unsupported file type. Please choose a .pdf, .epub, or .docx file.');
      return;
    }

    setUploadError(null);
    setSuccessMsg(null);
    setUploading(true);
    try {
      const result = await apiService.uploadDocument(file);
      setDoc(result);
      setSelectedIndices(new Set(result.sections.map((s) => s.index)));
      setDocSaveTitle(result.title);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to extract document.');
    } finally {
      setUploading(false);
    }
  };

  const toggleSection = (index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const getSelectedText = () => {
    if (!doc) return '';
    return doc.sections
      .filter((s) => selectedIndices.has(s.index))
      .map((s) => s.content)
      .join('\n\n');
  };

  const handleLoadSelectedIntoEditor = () => {
    const combined = getSelectedText();
    if (!combined.trim()) {
      setUploadError('Select at least one section to load.');
      return;
    }
    setUploadError(null);
    onLoadText(combined, doc?.title);
    setSuccessMsg(`Loaded "${doc?.title || 'document'}" into editor.`);
  };

  // Direct save of uploaded document to Cloud Folder
  const handleSaveUploadedDoc = async (alsoLoadIntoEditor: boolean = false) => {
    if (!doc) return;
    const contentToSave = getSelectedText();
    if (!contentToSave.trim()) {
      setUploadError('Select at least one section to save.');
      return;
    }

    setIsSavingUploadedDoc(true);
    setUploadError(null);
    setSuccessMsg(null);
    try {
      const titleToSave = docSaveTitle.trim() || doc.title || `Document ${new Date().toLocaleDateString()}`;
      const folderToSave = docSaveFolder.trim() || 'Books';

      await apiService.saveDocumentToLibrary({
        title: titleToSave,
        folderName: folderToSave,
        content: contentToSave,
        fileType: doc.fileType,
      });

      setSuccessMsg(`Saved "${titleToSave}" to folder "${folderToSave}".`);
      await refreshLibrary(activeFolder);

      if (alsoLoadIntoEditor) {
        onLoadText(contentToSave, titleToSave);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to save document to cloud.');
    } finally {
      setIsSavingUploadedDoc(false);
    }
  };

  const handleRemoveDoc = async () => {
    if (doc) {
      await apiService.deleteDocument(doc.id).catch(() => {});
    }
    setDoc(null);
    setSelectedIndices(new Set());
    setUploadError(null);
  };

  // Save current editor text to library
  const handleSaveEditorText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentText.trim()) {
      setLibraryError('Enter or upload some text before saving.');
      return;
    }

    setIsSavingEditorText(true);
    setLibraryError(null);
    setSuccessMsg(null);
    try {
      const titleToSave = editorSaveTitle.trim() || suggestedTitle || `Note ${new Date().toLocaleDateString()}`;
      const folderToSave = editorSaveFolder.trim() || 'General';
      await apiService.saveDocumentToLibrary({
        title: titleToSave,
        folderName: folderToSave,
        content: currentText,
        fileType: 'text',
      });
      setEditorSaveTitle('');
      setSuccessMsg(`Saved "${titleToSave}" to folder "${folderToSave}".`);
      await refreshLibrary(activeFolder);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Failed to save document to cloud.');
    } finally {
      setIsSavingEditorText(false);
    }
  };

  const handleOpenSaved = async (savedDoc: SavedDocumentSummary) => {
    setLibraryError(null);
    try {
      const detail = await apiService.getSavedDocument(savedDoc.id);
      onLoadText(detail.content, detail.title);
      setSuccessMsg(`Loaded "${detail.title}" into editor.`);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Failed to open saved document.');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    setLibraryError(null);
    try {
      await apiService.deleteSavedDocument(id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      await refreshLibrary(activeFolder);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Failed to delete document.');
    }
  };

  const allFolderSuggestions = Array.from(new Set([...DEFAULT_FOLDERS, ...folders]));

  return (
    <section className="card doc-manager-card">
      <div className="card-header">
        <div className="doc-manager-header">
          <BookIcon size={20} className="novel-brand-icon" />
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Document Reader &amp; Saved Cloud Folders</h2>
            <p className="text-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
              Upload .PDF, .EPUB, or .DOCX files, save them directly to cloud folders, and load anytime.
            </p>
          </div>
        </div>

        <div className="card-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? 'Extracting...' : '+ Upload Document'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void refreshLibrary(activeFolder)}
            disabled={loadingLibrary}
            title="Refresh saved folders"
          >
            <RefreshIcon size={14} />
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.epub,.docx,application/pdf,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />

      {/* 1. Uploader Dropzone / Preview */}
      {!doc ? (
        <div
          className="dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          style={{ marginBottom: '16px' }}
        >
          <p style={{ margin: 0 }}>
            Drag &amp; drop a <strong>.pdf</strong>, <strong>.epub</strong>, or <strong>.docx</strong> file here, or
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? 'Extracting text...' : 'Choose PDF, EPUB or DOCX'}
          </button>
          <span className="text-muted" style={{ fontSize: '0.78rem' }}>
            Max file size: 50 MB
          </span>
        </div>
      ) : (
        <div className="doc-preview" style={{ marginBottom: '16px' }}>
          <div className="doc-meta">
            <div>
              <strong>{doc.title}</strong>
              {doc.author && <span className="text-muted"> by {doc.author}</span>}
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className="badge">
                {doc.fileType.toUpperCase()} &bull; {doc.sectionCount} sections &bull; {doc.totalCharacters.toLocaleString()} chars
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleRemoveDoc()}
              >
                Close
              </button>
            </div>
          </div>

          {/* Direct Save-to-Folder Box for Uploaded Document */}
          <div className="doc-save-inline-box">
            <div className="doc-save-inline-title">
              <SaveIcon size={14} />
              <span>Save Extracted Document to Cloud Folder</span>
            </div>
            <div className="save-doc-form">
              <input
                type="text"
                className="library-input"
                placeholder="Document title..."
                value={docSaveTitle}
                onChange={(e) => setDocSaveTitle(e.target.value)}
              />
              <input
                type="text"
                className="library-input folder-input"
                list="murmur-doc-folder-list"
                placeholder="Folder..."
                value={docSaveFolder}
                onChange={(e) => setDocSaveFolder(e.target.value)}
              />
              <datalist id="murmur-doc-folder-list">
                {allFolderSuggestions.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={isSavingUploadedDoc || selectedIndices.size === 0}
                onClick={() => void handleSaveUploadedDoc(false)}
                title="Save document sections to Cloud Folder"
              >
                <SaveIcon size={13} />
                <span>{isSavingUploadedDoc ? 'Saving...' : 'Save to Folder'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isSavingUploadedDoc || selectedIndices.size === 0}
                onClick={() => void handleSaveUploadedDoc(true)}
                title="Save to folder and load into editor"
              >
                Save &amp; Load into Editor
              </button>
            </div>
          </div>

          <div className="section-toolbar" style={{ marginTop: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedIndices(new Set(doc.sections.map((s) => s.index)))}
            >
              Select All
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIndices(new Set())}
            >
              Deselect All
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLoadSelectedIntoEditor}
              disabled={selectedIndices.size === 0}
            >
              Load Selected ({selectedIndices.size}) into Editor
            </button>
          </div>

          <div className="section-list">
            {doc.sections.map((section) => (
              <label key={section.index} className="section-item">
                <input
                  type="checkbox"
                  checked={selectedIndices.has(section.index)}
                  onChange={() => toggleSection(section.index)}
                />
                <span className="section-title">{section.title}</span>
                <span className="text-muted" style={{ fontSize: '0.78rem' }}>
                  {section.characterCount.toLocaleString()} chars
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {uploadError && <p className="error-banner">{uploadError}</p>}
      {successMsg && <p className="library-success">{successMsg}</p>}

      {/* Subtle Divider */}
      <div className="doc-manager-divider" />

      {/* 2. Saved Cloud Folders Section */}
      <div className="doc-manager-section-label">
        <FolderIcon size={16} />
        <span>Saved Cloud Folders &amp; Library</span>
      </div>

      {/* Save current editor text bar */}
      <form className="save-doc-form" onSubmit={(e) => void handleSaveEditorText(e)} style={{ marginBottom: '14px' }}>
        <input
          type="text"
          className="library-input"
          placeholder="Document title from editor..."
          value={editorSaveTitle}
          onChange={(e) => setEditorSaveTitle(e.target.value)}
        />
        <input
          type="text"
          className="library-input folder-input"
          list="murmur-editor-folder-list"
          placeholder="Folder name..."
          value={editorSaveFolder}
          onChange={(e) => setEditorSaveFolder(e.target.value)}
        />
        <datalist id="murmur-editor-folder-list">
          {allFolderSuggestions.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          disabled={isSavingEditorText || !currentText.trim()}
          title="Save current editor text to folder"
        >
          <SaveIcon size={13} />
          <span>{isSavingEditorText ? 'Saving...' : 'Save Editor Text'}</span>
        </button>
      </form>

      {libraryError && <p className="error-banner">{libraryError}</p>}

      {/* Folder Tabs */}
      <div className="folder-tabs" role="tablist" aria-label="Filter by folder" style={{ marginBottom: '12px' }}>
        <button
          type="button"
          className={`folder-tab ${activeFolder === 'All' ? 'active' : ''}`}
          onClick={() => {
            setActiveFolder('All');
            void refreshLibrary('All');
          }}
        >
          All
        </button>
        {folders.map((folder) => (
          <button
            key={folder}
            type="button"
            className={`folder-tab ${activeFolder === folder ? 'active' : ''}`}
            onClick={() => {
              setActiveFolder(folder);
              void refreshLibrary(folder);
            }}
          >
            {folder}
          </button>
        ))}
      </div>

      {/* Document List */}
      {documents.length === 0 ? (
        <p className="text-muted" style={{ fontSize: '0.85rem', padding: '12px 0' }}>
          {loadingLibrary ? 'Loading saved documents...' : 'No saved documents in this folder yet.'}
        </p>
      ) : (
        <ul className="saved-doc-list">
          {documents.map((savedDoc) => (
            <li key={savedDoc.id} className="saved-doc-item">
              <div className="saved-doc-meta">
                <strong>{savedDoc.title}</strong>
                <span className="text-muted">
                  <span className="folder-pill">{savedDoc.folderName}</span> &bull;{' '}
                  {savedDoc.characterCount.toLocaleString()} chars &bull;{' '}
                  {new Date(savedDoc.updatedAtUtc).toLocaleDateString()}
                </span>
              </div>
              <div className="saved-doc-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleOpenSaved(savedDoc)}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleDeleteSaved(savedDoc.id)}
                  title="Delete saved document"
                  aria-label={`Delete ${savedDoc.title}`}
                >
                  <TrashIcon size={12} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
