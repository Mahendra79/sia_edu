from django.urls import path

from apex import capstone_views, challenge_views, duel_views, research_views, team_views, views

urlpatterns = [
    path("program/", views.ProgramView.as_view(), name="apex-program"),
    path("register/", views.RegisterView.as_view(), name="apex-register"),
    path("portal/", views.PortalView.as_view(), name="apex-portal"),
    path("quizzes/<int:quiz_id>/", views.QuizView.as_view(), name="apex-quiz"),
    path("attempts/<int:attempt_id>/", views.AttemptView.as_view(), name="apex-attempt"),
    path("activities/<int:activity_id>/file/", views.ActivityFileView.as_view(), name="apex-activity-file"),
    path("research-idea/", research_views.ResearchIdeaView.as_view(), name="apex-research-idea"),
    path("research-idea/<int:idea_id>/file/", research_views.ResearchIdeaFileView.as_view(), name="apex-research-file"),
    path("admin/research-ideas/", research_views.AdminResearchIdeasView.as_view(), name="apex-admin-research-ideas"),
    path(
        "admin/research-ideas/<int:idea_id>/",
        research_views.AdminResearchIdeaDetailView.as_view(),
        name="apex-admin-research-idea",
    ),
    path("capstone/", capstone_views.CapstoneView.as_view(), name="apex-capstone"),
    path("capstone/files/<str:kind>/", capstone_views.CapstoneFileUploadView.as_view(), name="apex-capstone-upload"),
    path("capstone/download/<int:file_id>/", capstone_views.CapstoneFileView.as_view(), name="apex-capstone-file"),
    path("admin/capstone/", capstone_views.AdminCapstoneView.as_view(), name="apex-admin-capstone"),
    path(
        "admin/capstone/teams/<int:team_id>/",
        capstone_views.AdminCapstoneTeamView.as_view(),
        name="apex-admin-capstone-team",
    ),
    path(
        "admin/capstone/people/<int:registration_id>/",
        capstone_views.AdminCapstoneSubmitterView.as_view(),
        name="apex-admin-capstone-person",
    ),
    path("explores/<int:explore_id>/open/", team_views.ExploreOpenView.as_view(), name="apex-explore-open"),
    path("challenges/<int:challenge_id>/", challenge_views.ChallengeView.as_view(), name="apex-challenge"),
    path("challenges/<int:challenge_id>/duel/", duel_views.DuelView.as_view(), name="apex-duel"),
    path(
        "admin/challenge-attempts/<int:attempt_id>/computer/",
        duel_views.AdminDuelComputerView.as_view(),
        name="apex-admin-duel-computer",
    ),
    path(
        "challenge-attempts/<int:attempt_id>/",
        challenge_views.ChallengeAttemptView.as_view(),
        name="apex-challenge-attempt",
    ),
    path("admin/program/", views.AdminProgramView.as_view(), name="apex-admin-program"),
    path("admin/registrations/", team_views.AdminPeopleView.as_view(), name="apex-admin-registrations"),
    path(
        "admin/registrations/<int:registration_id>/",
        team_views.AdminPersonView.as_view(),
        name="apex-admin-registration",
    ),
    path("admin/teams/", team_views.AdminTeamsView.as_view(), name="apex-admin-teams"),
    path("admin/teams/auto/", team_views.AdminAutoTeamsView.as_view(), name="apex-admin-teams-auto"),
    path("admin/teams/<int:item_id>/", team_views.AdminTeamDetailView.as_view(), name="apex-admin-team"),
    path("admin/explores/", team_views.AdminExploresView.as_view(), name="apex-admin-explores"),
    path("admin/explores/<int:item_id>/", team_views.AdminExploreDetailView.as_view(), name="apex-admin-explore"),
    path("admin/challenges/", team_views.AdminChallengesView.as_view(), name="apex-admin-challenges"),
    path(
        "admin/challenges/<int:item_id>/", team_views.AdminChallengeDetailView.as_view(), name="apex-admin-challenge"
    ),
    path(
        "admin/challenges/<int:challenge_id>/results/",
        challenge_views.AdminChallengeResultsView.as_view(),
        name="apex-admin-challenge-results",
    ),
    path(
        "admin/challenge-attempts/<int:attempt_id>/",
        challenge_views.AdminChallengeAttemptView.as_view(),
        name="apex-admin-challenge-attempt",
    ),
    path("admin/quizzes/", views.AdminQuizzesView.as_view(), name="apex-admin-quizzes"),
    path("admin/quizzes/<int:quiz_id>/", views.AdminQuizDetailView.as_view(), name="apex-admin-quiz"),
    path("admin/quizzes/<int:quiz_id>/results/", views.AdminQuizResultsView.as_view(), name="apex-admin-results"),
    path("admin/quizzes/<int:quiz_id>/try/", views.AdminQuizTryView.as_view(), name="apex-admin-quiz-try"),
    path("admin/attempts/<int:attempt_id>/", views.AdminAttemptDetailView.as_view(), name="apex-admin-attempt"),
    path("admin/activities/", views.AdminActivitiesView.as_view(), name="apex-admin-activities"),
    path("admin/activities/<int:activity_id>/", views.AdminActivityDetailView.as_view(), name="apex-admin-activity"),
]
