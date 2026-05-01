"""
Assessment API endpoints.
Handles quiz creation, question management, and answer submission.
"""
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.assessment import QuestionBank, AssessmentSession, AssessmentAttempt, QuestionType, AssessmentType
from app.models.session import TrainingSession
from app.models.user import User
from app.api.auth import get_current_user

router = APIRouter(prefix="/assessments", tags=["Assessments"])


# ═══════════════════════════════════════════
# PYDANTIC SCHEMAS
# ═══════════════════════════════════════════

class QuestionCreate(BaseModel):
    session_id: int
    question_text: str
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: str  # 'A', 'B', 'C', or 'D'
    explanation: Optional[str] = None
    difficulty: int = 2  # 1=easy, 2=medium, 3=hard
    marks: int = 1


class QuestionResponse(BaseModel):
    id: int
    session_id: int
    question_text: str
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: Optional[str] = None  # Hidden for trainees during exam
    explanation: Optional[str] = None
    difficulty: int
    marks: int
    
    class Config:
        from_attributes = True


class StartAssessmentRequest(BaseModel):
    session_id: int
    assessment_type: str  # 'PRE_TEST' or 'POST_TEST'


class SubmitAnswerRequest(BaseModel):
    question_id: int
    selected_answer: str  # 'A', 'B', 'C', or 'D'


class AssessmentResultResponse(BaseModel):
    assessment_id: int
    total_questions: int
    answered: int
    correct_answers: int
    score_percentage: float
    passed: bool


# ═══════════════════════════════════════════
# ENDPOINTS - Question Management
# ═══════════════════════════════════════════

@router.post("/questions", response_model=QuestionResponse, status_code=201)
async def create_question(
    question_data: QuestionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Create a new question for a session.
    Only trainers can create questions.
    """
    if current_user.role != "TRAINER":
        raise HTTPException(status_code=403, detail="Only trainers can create questions")
    
    session = db.query(TrainingSession).filter(
        TrainingSession.id == question_data.session_id
    ).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    if session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this session")
    
    # Create question
    new_question = QuestionBank(
        session_id=question_data.session_id,
        question_text=question_data.question_text,
        option_a=question_data.option_a,
        option_b=question_data.option_b,
        option_c=question_data.option_c,
        option_d=question_data.option_d,
        correct_answer=question_data.correct_answer,
        explanation=question_data.explanation,
        difficulty=question_data.difficulty,
        marks=question_data.marks,
        created_by_id=current_user.id,
        created_at=datetime.utcnow()
    )
    
    db.add(new_question)
    db.commit()
    db.refresh(new_question)
    
    return QuestionResponse.from_orm(new_question)


@router.get("/questions/session/{session_id}", response_model=List[QuestionResponse])
async def get_session_questions(
    session_id: int,
    include_answers: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get all questions for a session.
    Trainers see answers, trainees don't (unless include_answers=True after completion).
    """
    session = db.query(TrainingSession).filter(TrainingSession.id == session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    questions = db.query(QuestionBank).filter(
        QuestionBank.session_id == session_id
    ).all()
    
    result = []
    for q in questions:
        q_dict = QuestionResponse.from_orm(q).dict()
        
        # Hide correct answer for trainees during active assessment
        if current_user.role == "TRAINEE" and not include_answers:
            q_dict["correct_answer"] = None
            q_dict["explanation"] = None
        
        result.append(QuestionResponse(**q_dict))
    
    return result


@router.delete("/questions/{question_id}")
async def delete_question(
    question_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Delete a question (trainers only)."""
    question = db.query(QuestionBank).filter(QuestionBank.id == question_id).first()
    
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    
    session = db.query(TrainingSession).filter(TrainingSession.id == question.session_id).first()
    
    if session and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    db.delete(question)
    db.commit()
    
    return {"success": True, "message": "Question deleted"}


# ═══════════════════════════════════════════
# ENDPOINTS - Assessment Sessions
# ═══════════════════════════════════════════

@router.post("/start", status_code=201)
async def start_assessment(
    req: StartAssessmentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Start an assessment session for a trainee.
    """
    session = db.query(TrainingSession).filter(TrainingSession.id == req.session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    # Check if assessment already exists
    existing = db.query(AssessmentSession).filter(
        AssessmentSession.session_id == req.session_id,
        AssessmentSession.user_id == current_user.id,
        AssessmentSession.assessment_type == req.assessment_type
    ).first()
    
    if existing:
        return {
            "assessment_id": existing.id,
            "started_at": existing.started_at,
            "message": "Assessment already in progress"
        }
    
    # Create new assessment session
    assessment = AssessmentSession(
        session_id=req.session_id,
        user_id=current_user.id,
        assessment_type=req.assessment_type,
        started_at=datetime.utcnow(),
        status='IN_PROGRESS',
        created_at=datetime.utcnow()
    )
    
    db.add(assessment)
    db.commit()
    db.refresh(assessment)
    
    return {
        "assessment_id": assessment.id,
        "started_at": assessment.started_at,
        "message": "Assessment started"
    }


@router.post("/answer/{assessment_id}")
async def submit_answer(
    assessment_id: int,
    answer_data: SubmitAnswerRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submit answer for a question in assessment.
    """
    assessment = db.query(AssessmentSession).filter(
        AssessmentSession.id == assessment_id,
        AssessmentSession.user_id == current_user.id
    ).first()
    
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment not found")
    
    if assessment.status == 'COMPLETED':
        raise HTTPException(status_code=400, detail="Assessment already completed")
    
    # Get question
    question = db.query(QuestionBank).filter(QuestionBank.id == answer_data.question_id).first()
    
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    
    # Check if answer already exists
    existing = db.query(AssessmentAnswer).filter(
        AssessmentAnswer.assessment_session_id == assessment_id,
        AssessmentAnswer.question_id == answer_data.question_id
    ).first()
    
    if existing:
        # Update existing answer
        existing.selected_answer = answer_data.selected_answer
        existing.is_correct = (answer_data.selected_answer == question.correct_answer)
        existing.updated_at = datetime.utcnow()
    else:
        # Create new answer
        answer = AssessmentAnswer(
            assessment_session_id=assessment_id,
            question_id=answer_data.question_id,
            selected_answer=answer_data.selected_answer,
            is_correct=(answer_data.selected_answer == question.correct_answer),
            created_at=datetime.utcnow(),
            updated_at=datetime.utcnow()
        )
        db.add(answer)
    
    db.commit()
    
    return {"success": True, "message": "Answer saved"}


@router.post("/submit/{assessment_id}", response_model=AssessmentResultResponse)
async def submit_assessment(
    assessment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submit assessment and calculate results.
    """
    assessment = db.query(AssessmentSession).filter(
        AssessmentSession.id == assessment_id,
        AssessmentSession.user_id == current_user.id
    ).first()
    
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment not found")
    
    # Get all answers
    answers = db.query(AssessmentAnswer).filter(
        AssessmentAnswer.assessment_session_id == assessment_id
    ).all()
    
    # Get total questions
    total_questions = db.query(QuestionBank).filter(
        QuestionBank.session_id == assessment.session_id
    ).count()
    
    # Calculate score
    correct_count = sum(1 for a in answers if a.is_correct)
    answered_count = len(answers)
    
    score_percentage = (correct_count / total_questions * 100) if total_questions > 0 else 0
    
    # Update assessment
    assessment.completed_at = datetime.utcnow()
    assessment.score_percentage = score_percentage
    assessment.total_score = correct_count
    assessment.status = 'COMPLETED'
    
    # Get session passing threshold
    session = db.query(TrainingSession).filter(TrainingSession.id == assessment.session_id).first()
    passing_threshold = session.passing_threshold if session else 70.0
    
    passed = score_percentage >= passing_threshold
    
    db.commit()
    
    return AssessmentResultResponse(
        assessment_id=assessment_id,
        total_questions=total_questions,
        answered=answered_count,
        correct_answers=correct_count,
        score_percentage=score_percentage,
        passed=passed
    )


@router.get("/results/{assessment_id}", response_model=AssessmentResultResponse)
async def get_assessment_results(
    assessment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get results for a completed assessment."""
    assessment = db.query(AssessmentSession).filter(
        AssessmentSession.id == assessment_id
    ).first()
    
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment not found")
    
    # Permission check
    if assessment.user_id != current_user.id:
        session = db.query(TrainingSession).filter(TrainingSession.id == assessment.session_id).first()
        if session and session.trainer_id != current_user.id and current_user.role != "SUPERVISOR":
            raise HTTPException(status_code=403, detail="Not authorized")
    
    if assessment.status != 'COMPLETED':
        raise HTTPException(status_code=400, detail="Assessment not completed yet")
    
    # Get totals
    total_questions = db.query(QuestionBank).filter(
        QuestionBank.session_id == assessment.session_id
    ).count()
    
    answers = db.query(AssessmentAnswer).filter(
        AssessmentAnswer.assessment_session_id == assessment_id
    ).all()
    
    correct_count = sum(1 for a in answers if a.is_correct)
    
    session = db.query(TrainingSession).filter(TrainingSession.id == assessment.session_id).first()
    passing_threshold = session.passing_threshold if session else 70.0
    
    return AssessmentResultResponse(
        assessment_id=assessment_id,
        total_questions=total_questions,
        answered=len(answers),
        correct_answers=correct_count,
        score_percentage=assessment.score_percentage,
        passed=(assessment.score_percentage >= passing_threshold)
    )
