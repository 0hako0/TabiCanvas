import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Image as ImageIcon, MessageCircle, Pencil, Trash2, X } from 'lucide-react';
import { PREFECTURES } from '../data/prefectures';
import type { Prefecture, PrefectureVisit, Profile, VisitPhoto } from '../types';

type Props = {
  visits: PrefectureVisit[];
  selected: Prefecture | null;
  currentUserId: string;
  profiles: Profile[];
  onEditVisit: (visit: PrefectureVisit) => void;
  onDeleteVisit: (visitId: string) => void;
  onSaveComment: (visit: PrefectureVisit, body: string) => void;
  onDeleteComment: (commentId: string) => void;
};

function getPhotoThumb(photo: VisitPhoto) {
  return photo.thumbnail_url ?? photo.public_url ?? photo.original_url ?? '';
}

function getPhotoOriginal(photo: VisitPhoto) {
  const originalUrl = photo.original_url && /^https?:\/\//.test(photo.original_url) ? photo.original_url : null;
  return originalUrl ?? photo.public_url ?? photo.thumbnail_url ?? '';
}

export function TimelinePanel({
  visits,
  selected,
  currentUserId,
  profiles,
  onEditVisit,
  onDeleteVisit,
  onSaveComment,
  onDeleteComment,
}: Props) {
  const [scope, setScope] = useState<'selected' | 'all'>('all');

  useEffect(() => {
    setScope(selected ? 'selected' : 'all');
  }, [selected?.id]);

  const scopedVisits = scope === 'selected' && selected ? visits.filter((visit) => visit.prefecture_id === selected.id) : visits;

  return (
    <section className="timeline">
      <div className="timeline-head">
        <div className="section-title">
          <Clock size={18} />
          <h2>{scope === 'selected' && selected ? `${selected.name}の思い出` : 'すべての思い出'}</h2>
        </div>
        <div className="segmented-control" aria-label="タイムライン表示切り替え">
          <button className={scope === 'selected' ? 'is-active' : ''} onClick={() => setScope('selected')} disabled={!selected}>
            選択中の県
          </button>
          <button className={scope === 'all' ? 'is-active' : ''} onClick={() => setScope('all')}>
            すべて
          </button>
        </div>
      </div>
      {scopedVisits.length === 0 ? (
        <p className="empty">
          {scope === 'selected' && selected
            ? `${selected.name}の旅行記録はまだありません。`
            : 'まだ旅行記録がありません。地図から都道府県を選んで、最初の思い出を残しましょう。'}
        </p>
      ) : (
        scopedVisits.map((visit) => (
          <TimelineCard
            key={visit.id}
            visit={visit}
            currentUserId={currentUserId}
            profiles={profiles}
            onEditVisit={onEditVisit}
            onDeleteVisit={onDeleteVisit}
            onSaveComment={onSaveComment}
            onDeleteComment={onDeleteComment}
          />
        ))
      )}
    </section>
  );
}

type CardProps = {
  visit: PrefectureVisit;
  currentUserId: string;
  profiles: Profile[];
  onEditVisit: (visit: PrefectureVisit) => void;
  onDeleteVisit: (visitId: string) => void;
  onSaveComment: (visit: PrefectureVisit, body: string) => void;
  onDeleteComment: (commentId: string) => void;
};

function TimelineCard({
  visit,
  currentUserId,
  profiles,
  onEditVisit,
  onDeleteVisit,
  onSaveComment,
  onDeleteComment,
}: CardProps) {
  const [commentBody, setCommentBody] = useState('');
  // コメント欄は押したときだけ開き、思い出の一覧を短く保つ
  const [isCommentFormOpen, setIsCommentFormOpen] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<VisitPhoto | null>(null);
  const prefectureName = PREFECTURES.find((prefecture) => prefecture.id === visit.prefecture_id)?.name;
  const profileById = new Map(profiles.map((profile) => [profile.user_id, profile]));
  const comments = [...(visit.visit_comments ?? [])].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  function handleCommentSubmit(event: FormEvent) {
    event.preventDefault();
    if (!commentBody.trim()) return;
    onSaveComment(visit, commentBody.trim());
    setCommentBody('');
    setIsCommentFormOpen(false);
  }

  return (
    <article className="visit-card">
      <div className="visit-card-head">
        <div>
          <time>{visit.visited_on}</time>
          <h3>{prefectureName}・{visit.place_name}</h3>
        </div>
        <div className="card-actions">
          <button className="icon-button small" aria-label="旅行記録を編集" onClick={() => onEditVisit(visit)}>
            <Pencil size={16} />
          </button>
          <button className="icon-button small" aria-label="旅行記録を削除" onClick={() => onDeleteVisit(visit.id)}>
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {visit.photos?.length ? (
        <div className="photo-strip-wrap">
          <div className="photo-count-badge">
            <ImageIcon size={14} />
            {visit.photos.length}枚
          </div>
          <div className="photo-strip" aria-label={`${visit.place_name}の写真`}>
            {visit.photos.map((photo) => (
              <button key={photo.id} type="button" className="photo-strip-item" onClick={() => setPreviewPhoto(photo)}>
                <img src={getPhotoThumb(photo)} alt={`${visit.place_name}の写真`} loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {visit.memo && <p>{visit.memo}</p>}
      <div className="tag-row">
        {visit.tags.map((tag) => (
          <span key={tag}>#{tag}</span>
        ))}
        {visit.nights > 0 && <span>{visit.nights}泊</span>}
      </div>

      <div className={`comment-box ${comments.length === 0 && !isCommentFormOpen ? 'is-empty' : ''}`}>
        {comments.length > 0 && (
          <div className="comment-title">
            <MessageCircle size={16} />
            <strong>コメント {comments.length}件</strong>
          </div>
        )}
        {comments.map((comment) => {
          const isMine = comment.user_id === currentUserId;
          return (
            <div key={comment.id} className={`comment-bubble ${isMine ? 'mine' : 'partner'}`}>
              <strong>{profileById.get(comment.user_id ?? '')?.nickname ?? (isMine ? '自分' : 'メンバー')}</strong>
              <p>{comment.body}</p>
              <small>
                {new Date(comment.created_at).toLocaleString('ja-JP', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
              {isMine && (
                <button
                  type="button"
                  className="text-button inline"
                  onClick={() => {
                    if (confirm('このコメントを削除しますか？')) onDeleteComment(comment.id);
                  }}
                >
                  削除
                </button>
              )}
            </div>
          );
        })}
        {isCommentFormOpen ? (
          <form className="comment-form" onSubmit={handleCommentSubmit}>
            <textarea
              value={commentBody}
              onChange={(event) => setCommentBody(event.target.value)}
              placeholder="コメントを書く"
              rows={2}
              autoFocus
            />
            <div className="comment-form-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setIsCommentFormOpen(false);
                  setCommentBody('');
                }}
              >
                やめる
              </button>
              <button className="secondary-button">送信</button>
            </div>
          </form>
        ) : (
          <button type="button" className="comment-open-button" onClick={() => setIsCommentFormOpen(true)}>
            <MessageCircle size={16} />
            コメントを書く
          </button>
        )}
      </div>

      {previewPhoto &&
        createPortal(
          <div className="photo-lightbox" role="dialog" aria-modal="true" aria-label="写真を拡大表示" onClick={() => setPreviewPhoto(null)}>
            <button className="icon-button small" aria-label="閉じる" onClick={() => setPreviewPhoto(null)}>
              <X size={16} />
            </button>
            <img
              src={getPhotoOriginal(previewPhoto)}
              alt={`${visit.place_name}の写真`}
              loading="eager"
              decoding="async"
              onClick={(event) => event.stopPropagation()}
            />
          </div>,
          document.body,
        )}
    </article>
  );
}
