import QuestionReview from '../components/QuestionReview';
import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { studentAPI } from '../utils/api';
import Card from '../components/Card';
import Button from '../components/Button';
import { Award, Timer, ArrowLeft, Check, X, HelpCircle } from 'lucide-react';

export default function ResultDetail() {
  const { resultId } = useParams();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (resultId) {
      studentAPI.getResultDetail(resultId).then((res) => {
        setResult(res.data);
        setLoading(false);
      }).catch(err => {
        console.error(err);
        setLoading(false);
      });
    }
  }, [resultId]);

  if (loading) {
    return (
      <div className="flex h-[80vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  if (!result || !result.test) {
    return (
      <div className="text-center py-12">
        <p className="text-sm text-slate-500 dark:text-slate-400">Scorecard details could not be loaded.</p>
        <Link to="/dashboard" className="text-xs text-primary-500 mt-2 block font-bold">Back to Dashboard</Link>
      </div>
    );
  }

  const test = result.test;

  return (
    <div className="max-w-3xl mx-auto space-y-6 py-6">
      {/* Header back button */}
      <div className="flex items-center gap-2">
        <Link to="/dashboard">
          <button className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300">
            <ArrowLeft className="w-4 h-4" />
          </button>
        </Link>
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white">Scorecard Details</h1>
          <p className="text-[10px] text-slate-400 font-bold tracking-wide">{test.title}</p>
        </div>
      </div>

      {/* Accuracy metrics card */}
      <Card className="text-center p-8">
        <div className="inline-flex p-4 rounded-full bg-primary-50 dark:bg-primary-950/20 text-primary-500 mb-4">
          <Award className="w-10 h-10" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Review Summary</h2>
        <p className="text-xs text-slate-400 mt-1 capitalize">{test.type || 'Quiz'} scorecard details</p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-xl mx-auto mt-6">
          <div className="p-4 rounded-2xl bg-slate-50/50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800/40">
            <p className={`text-2xl font-black ${result.isPassed ? 'text-emerald-500' : 'text-rose-500'}`}>{result.percentage}%</p>
            <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-1">Score Percent</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50/50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800/40">
            <p className="text-2xl font-black text-slate-700 dark:text-slate-200">{result.correctAnswers} / {result.totalQuestions}</p>
            <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-1">Correct Answers</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50/50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800/40">
            <p className="text-2xl font-black text-slate-700 dark:text-slate-200">{Math.round(result.timeTaken / 60)}m</p>
            <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-1">Time Taken</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50/50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800/40">
            <p className={`text-2xl font-black ${result.isPassed ? 'text-emerald-500' : 'text-rose-550'}`}>
              {result.isPassed ? 'PASSED' : 'FAILED'}
            </p>
            <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-1">Status</p>
          </div>
        </div>
      </Card>

      {/* Answer checklist details */}
      <h3 className="text-base font-bold text-slate-900 dark:text-white pl-1">Explanations Breakdown</h3>
      <div className="space-y-4">
        {(test.questions||[]).map((question,index)=><QuestionReview key={question._id} question={question} number={index+1} answer={(result.answers||[]).find(answer=>String(answer.question?._id||answer.question)===String(question._id))||{}}/>)}
      </div>
    </div>
  );
}
